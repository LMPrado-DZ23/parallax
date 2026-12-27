import {ToolError} from './errors.js';

// Never evict a job while its lifecycle can still write or its persistence failed.
export function pruneFinishedMissionJobs(jobs, terminalStates, limit) {
  const finished = [...jobs.values()].filter(job =>
    terminalStates.has(job.state) && !job.inFlight?.size && !job.persistenceError && !job.fenceError);
  for (const job of finished.slice(0, Math.max(0, finished.length - limit))) jobs.delete(job.id);
}

export function createMissionLocalOperations({jobs, activeStates, terminalStates, cancelMission, closeAdmission}) {
  async function missionShutdown({graceMs = 10_000, closeAdmission: shouldCloseAdmission = false} = {}) {
    if (shouldCloseAdmission) closeAdmission();
    const candidates = [...jobs.values()].filter(job =>
      activeStates.has(job.state) || job.inFlight?.size || job.persistenceError || job.fenceError);
    for (const job of candidates) {
      if (activeStates.has(job.state) && !job.controller.signal.aborted) {
        job.controller.abort(Object.assign(new Error('Runtime shutdown requested'), {code: 'cancelled'}));
      }
    }
    if (!candidates.length) return {settled: true, pending: []};
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve(false), Math.max(0, graceMs));
    });
    const pendingJobs = new Set(candidates.map(job => job.id));
    const allSettled = Promise.allSettled(candidates.map(async job => {
      // Launch can register execution after shutdown has begun. Drain until the
      // work set is empty, including work registered while awaiting launch.
      while (job.inFlight?.size) {
        // An operation may reject for cancellation without a failed write.
        // Persistence and fence failures are recorded at their own boundaries.
        await Promise.allSettled([...job.inFlight]);
      }
      // Also support callers that supply the original launch/settled contract.
      if (!job.inFlight) {
        const launched = await job.launchReady;
        if (launched.started && job.settled) await job.settled;
      }
      if (job.persistenceError || job.fenceError) throw job.persistenceError || job.fenceError;
      pendingJobs.delete(job.id);
    })).then(results => results.every(result => result.status === 'fulfilled'));
    const settled = await Promise.race([allSettled, timeout]);
    clearTimeout(timer);
    const pending = [...pendingJobs];
    return {settled, pending};
  }

  async function missionCancelOwnedLocal(memory, projectId, missionId) {
    const matches = [...jobs.values()].filter(job => job.project_id === projectId && job.mission_id === missionId && !terminalStates.has(job.state));
    if (matches.length !== 1) {
      throw new ToolError(matches.length ? 'mission_local_job_ambiguous' : 'mission_local_job_not_active',
        'Local cancellation requires exactly one in-process mission job');
    }
    if (matches[0].externalFence) throw new ToolError('mission_lease_required', 'External lease blocks local cancellation');
    return cancelMission(memory, matches[0].id);
  }

  return {missionShutdown, missionCancelOwnedLocal};
}
