import {ToolError} from './errors.js';

export function createMissionLocalOperations({jobs, activeStates, terminalStates, cancelMission, closeAdmission}) {
  async function missionShutdown({graceMs = 10_000, closeAdmission: shouldCloseAdmission = false} = {}) {
    if (shouldCloseAdmission) closeAdmission();
    const active = [...jobs.values()].filter(job => activeStates.has(job.state));
    for (const job of active) {
      if (!job.controller.signal.aborted) {
        job.controller.abort(Object.assign(new Error('Runtime shutdown requested'), {code: 'cancelled'}));
      }
    }
    if (!active.length) return {settled: true, pending: []};
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve(false), Math.max(0, graceMs));
    });
    const pendingJobs = new Set(active.map(job => job.id));
    const allSettled = Promise.allSettled(active.map(async job => {
      const launched = await job.launchReady;
      if (job.persistenceError) throw job.persistenceError;
      if (launched.started && job.settled) await job.settled;
      if (job.persistenceError) throw job.persistenceError;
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
