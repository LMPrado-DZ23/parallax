import {executeMission} from './mission-manager-execution.js';
import {saveLoopWrite} from './mission-manager-persistence.js';
import {countDagDispatches, nextResumeLineage, resumePersistedMission} from './mission-resume-lineage.js';
import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {validatePlan, planHash, fullPlanHash, dagSummary} from './mission-dag.js';
import {missionQueueSpec, validateMissionQueueSpec, MISSION_QUEUE_SPEC_LIMIT_BYTES} from './mission-queue-spec.js';
export {MISSION_QUEUE_SPEC_LIMIT_BYTES} from './mission-queue-spec.js';
import {createMissionLocalOperations, pruneFinishedMissionJobs} from './mission-local-operations.js';
import {recoverQueuedMissions} from './mission-recovery.js';
export {missionLifecycleForDag, JOB_TRANSITION_LIMIT} from './mission-recovery.js';
import {assertMissionFence, claimMissionFence, missionFenceForToken, releaseMissionFence, updateMissionFenced} from './mission-fencing.js';
import {assertLease, claimMission} from './coordination.js';
import {isPersistedTransitionRejection, canHandleTransitionRejection} from './mission-transition-rejection.js';
import {withMissionAdmission} from './mission-admission.js';
import {validateMissionTaskRedriveSpec, validateQueuedMissionTaskRedrive} from './mission-task-reconciliation.js';
import {findMissionStartReplay, prepareMissionStart, replayMissionStartAdmission} from './mission-idempotency.js';
import {uncertainDagNodes} from './mission-cancellation.js';
import {assertQueuedSwarmBudgetUnchanged} from './mission-swarm-queue-recovery.js';
// Persist mission job progress so another process can detect interrupted work.
const jobs = new Map();
let shuttingDown = false;
const ACTIVE = new Set(['queued', 'running']);
const TERMINAL = new Set(['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'resumed']);
const MAX_FINISHED_JOBS = 200;
const now = () => new Date().toISOString();
export const missionStartReplay = (memory, args = {}) => findMissionStartReplay(memory, args, jobs);
const localOperations = createMissionLocalOperations({jobs, activeStates: ACTIVE, terminalStates: TERMINAL,
  cancelMission: (...args) => missionCancel(...args), closeAdmission: () => { shuttingDown = true; }});
export const missionShutdown = (...args) => localOperations.missionShutdown(...args);
export const missionCancelOwnedLocal = (...args) => localOperations.missionCancelOwnedLocal(...args);
function get(id) {
  const job = jobs.get(id);
  if (!job) throw new ToolError('job_not_found', 'Mission job was not found');
  return job;
}

// Lifecycle work can outlive the business state, including final writes and fence release.
function trackJobWork(job, promise) {
  job.inFlight ||= new Set();
  job.inFlight.add(promise);
  promise.then(() => job.inFlight.delete(promise), () => job.inFlight.delete(promise));
  return promise;
}

function prune() {
  pruneFinishedMissionJobs(jobs, TERMINAL, MAX_FINISHED_JOBS);
}

// Record failures at the persistence boundary, independently of cancellation.
const saveLoop = async (memory, job, fields, options = {}) => {
  try {
    return await saveLoopWrite(memory, job, fields, options);
  } catch (error) {
    if (['mission_lease_lost', 'mission_lease_denied'].includes(error?.code)) job.fenceError ||= error;
    else if (!isPersistedTransitionRejection(error)) job.persistenceError ||= error;
    throw error;
  }
};

async function releaseJobFence(memory, job) {
  try {
    await releaseMissionFence(memory, job.project_id, job.mission_id, job.fence?.token || job.fenceToken);
  } catch (error) {
    job.fenceError = error;
    throw error;
  }
}

function launch(deps, job) {
  // Resumed jobs are copied from their predecessor; never share its work set.
  job.inFlight = new Set();
  return trackJobWork(job, launchJob(deps, job));
}

async function launchJob(deps, job) {
  if (shuttingDown) throw new ToolError('runtime_shutting_down', 'The runtime is stopping and does not accept new mission jobs');
  const cfg = deps.router?.cfg || {};
  job.deadline_at ||= new Date(Date.now() + (cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000)).toISOString();
  job.queueSpec = job.recoveryQueueSpec || missionQueueSpec(job);
  let markLaunchReady;
  job.launchReady = new Promise(resolve => { markLaunchReady = resolve; });
  jobs.set(job.id, job);
  prune();
  try {
    if (!job.resumed) {
      const existing = await deps.memory.getMission(job.project_id, job.mission_id);
      job.initializeMission = !existing || !existing.goal;
      job.tests_baseline = JSON.stringify(existing?.tests || {});
    }
    // Recovery reattaches the existing admission rather than replaying its submission.
    const admission = await withMissionAdmission(deps.memory, job.claimingQueued ? {...job, idempotency: undefined} : job, cfg, async () => {
      const leaseMs = Math.min(3_600_000, Math.max(300_000, cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000));
      job.fenceToken ||= crypto.randomUUID();
      if (job.recoveryClaimed) {
        // The scanner acquired the fresh fence and persisted the claim in its CAS.
      } else if (job.externalFence) {
        const lease = await claimMission(cfg, {project_id: job.project_id, mission_id: job.mission_id, identity: 'mission-job', lease_ms: leaseMs, lease_token: job.fenceToken}, deps.memory);
        job.fenceToken = lease.token;
        job.fence = {epoch: lease.epoch, token: lease.token};
      } else {
        const fence = await claimMissionFence(deps.memory, job.project_id, job.mission_id, job.fenceToken, new Date(Date.now() + leaseMs).toISOString());
        job.fence = {epoch: fence.epoch, token: job.fenceToken};
      }
      if (job.initializeMission) {
        const current = await deps.memory.getMission(job.project_id, job.mission_id);
        if (!current?.goal && job.goal) await updateMissionFenced(deps.memory, job.project_id, job.mission_id,
          {goal: job.goal, ...(job.acceptance_criteria?.length ? {acceptance_criteria: job.acceptance_criteria} : {})}, job.fence);
      }
      if (job.claimingQueued) {
        await deps.memory.mutateMission(job.project_id, job.mission_id, current => {
          if (job.fence) assertMissionFence(current, job.fence);
          if (current.job_queue?.job_id !== job.id || !['queued', 'claimed'].includes(current.job_queue.state) ||
              current.job_state?.job_id !== job.id || current.job_state.state !== 'queued') {
            throw new ToolError('mission_queue_changed', 'Queued mission changed before recovery could claim it');
          }
          if (job.recoverySwarmSnapshot) assertQueuedSwarmBudgetUnchanged(current, job.recoverySwarmSnapshot);
          if (job.redrive) validateQueuedMissionTaskRedrive(current, job.redrive, job.id, job.nodes);
          return {...current, job_queue: {...current.job_queue, state: 'claimed', updated_at: now()},
            sequence: (current.sequence || 0) + 1, updated_at: now()};
        });
      } else if (!job.recoveryClaimed) await saveLoop(deps.memory, job, {status: 'queued', queued_at: job.started_at});
    });
    if (admission?.replayed) {
      markLaunchReady({started: false});
      return replayMissionStartAdmission(admission, job, jobs);
    }
    if (job.controller.signal.aborted) {
      job.state = 'cancelled';
      job.reason = 'cancelled';
      await saveLoop(deps.memory, job, {status: 'cancelled', reason: 'cancelled', finished_at: now()}, {releaseFence: !job.externalFence});
      job.settled = Promise.resolve();
      markLaunchReady({started: true});
      return {job_id: job.id, project_id: job.project_id, mission_id: job.mission_id,
        status: job.state, max_iterations: job.max_iterations, lease_token: job.fenceToken};
    }
  } catch (error) {
    let failure = error;
    if (job.fence && !job.externalFence && !job.persistenceError && !job.fenceError) {
      try { await releaseJobFence(deps.memory, job); }
      catch (fenceError) { failure = new AggregateError([error, fenceError], 'Mission launch and fence release failed'); }
    }
    if (!job.persistenceError && !job.fenceError) jobs.delete(job.id);
    markLaunchReady({started: false, error: failure});
    throw failure;
  }
  job.pendingRenewals ||= new Set();
  const leaseTimer = setInterval(() => {
    const leaseMs = Math.min(3_600_000, Math.max(300_000, cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000));
    const renew = job.externalFence
      ? claimMission(cfg, {project_id: job.project_id, mission_id: job.mission_id, identity: 'mission-job', lease_ms: leaseMs, lease_token: job.fenceToken}, deps.memory)
      : claimMissionFence(deps.memory, job.project_id, job.mission_id, job.fenceToken, new Date(Date.now() + leaseMs).toISOString());
    const pending = renew.then(fence => {
      job.fenceToken = fence.token || job.fenceToken;
      job.fence = {epoch: fence.epoch, token: job.fenceToken};
    }).catch(error => { job.leaseLost = true; job.fenceError = error; job.controller.abort(error); });
    job.pendingRenewals.add(pending);
    pending.then(() => job.pendingRenewals.delete(pending));
  }, Math.max(10_000, Math.floor(Math.min(3_600_000, Math.max(300_000, cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000)) / 3)));
  leaseTimer.unref?.();
  const remainingDeadlineMs = job.deadline_at ? Date.parse(job.deadline_at) - Date.now() : null;
  const timer = setTimeout(() => job.controller.abort(new DOMException('Mission deadline exceeded', 'TimeoutError')),
    Math.max(1, Math.min(cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000,
      Number.isFinite(remainingDeadlineMs) ? remainingDeadlineMs : Number.MAX_SAFE_INTEGER)));
  timer.unref?.();
  job.settled = executeMission(job, deps, saveLoop).catch(async error => {
    // A rejected transition is a known atomic refusal. Preserve the persisted
    // state and report failure locally without attempting another state write.
    if (canHandleTransitionRejection(error, job)) {
      job.state = 'failed';
      job.reason = error.code;
      return;
    }
    // Do not overwrite an uncertain write with a second, invented outcome.
    if (job.persistenceError || job.fenceError) throw job.persistenceError || job.fenceError;
    job.state = ['cancelled', 'deadline_exceeded'].includes(error?.code) ? error.code : 'failed';
    job.reason = error instanceof ToolError ? error.code : 'internal_error';
    const uncertainNodes = uncertainDagNodes(job.dag);
    if (uncertainNodes.length) job.failed_nodes = uncertainNodes;
    await saveLoop(deps.memory, job, {status: job.state, reason: job.reason, finished_at: now(),
      ...(job.dag ? {dag: dagSummary(job.dag)} : {}), ...(job.failed_nodes ? {failed_nodes: job.failed_nodes} : {})});
  }).finally(async () => {
    clearTimeout(timer);
    clearInterval(leaseTimer);
    await Promise.allSettled([...job.pendingRenewals]);
    if (!job.externalFence && !job.persistenceError && !job.fenceError) await releaseJobFence(deps.memory, job);
  });
  trackJobWork(job, job.settled);
  markLaunchReady({started: true});
  return {job_id: job.id, project_id: job.project_id, mission_id: job.mission_id, status: job.state, max_iterations: job.max_iterations, lease_token: job.fenceToken};
}

export function missionRecoverQueued(deps) {
  return recoverQueuedMissions(deps, {jobs, ACTIVE, launch, validateMissionQueueSpec});
}

export function startMissionQueueWorker(deps, {logger = {warn() {}, info() {}}, intervalMs = 15_000} = {}) {
  let stopped = false;
  let inFlight = null;
  const tick = () => {
    if (inFlight || stopped) return inFlight;
    inFlight = (async () => {
      try {
        const result = await missionRecoverQueued(deps);
        if (result.started || result.blocked || result.expired) logger.info('mission_queue_recovery', result);
      } catch (error) {
        logger.warn('mission_queue_scan_failed', {error_name: error?.name});
      }
    })().finally(() => { inFlight = null; });
    return inFlight;
  };
  void tick();
  const timer = setInterval(() => { void tick(); }, Math.max(1000, intervalMs));
  timer.unref?.();
  return {stop: async (graceMs = 10_000) => {
    stopped = true;
    clearInterval(timer);
    if (!inFlight) return {settled: true};
    let timeout;
    const expired = new Promise(resolve => { timeout = setTimeout(() => resolve(false), Math.max(0, graceMs)); });
    const settled = await Promise.race([inFlight.then(() => true), expired]);
    clearTimeout(timeout);
    return {settled};
  }};
}

export function missionStart(deps, args = {}) {
  const start = prepareMissionStart(args), nodes = start.nodes;
  if (args.max_calls !== undefined && (!start.idempotency || !Number.isSafeInteger(args.max_calls) ||
      args.max_calls < 1 || args.max_calls > 100)) throw new ToolError('invalid_argument', 'Provider call limit requires an idempotency key and an integer from 1 to 100');
  return launch(deps, {
    ...(args.max_calls !== undefined ? {providerCallLimit:args.max_calls, providerCallCount:0} : {}),
    ...(nodes ? {nodes, plan_hash: planHash(nodes), resume_plan: args.resume_plan === true} : {}),
    ...(args.redrive ? {redrive: args.redrive} : {}),
    id: `job-${crypto.randomUUID()}`, project_id: start.projectId, mission_id: start.missionId, goal: args.goal,
    ...(args.fence_token ? {fenceToken: args.fence_token, externalFence: args.external_fence === true} : {}),
    roles: start.roles, routing_strategy: start.routingStrategy, acceptance_criteria: args.acceptance_criteria,
    max_iterations: start.maxIterations, ...(start.idempotency ? {idempotency: start.idempotency} : {}), iteration: 0, repeats: 0, state: 'queued', started_at: now(), controller: new AbortController(), pauseRequested: false
  });
}

export async function missionStatus(memory, {job_id, project_id, mission_id} = {}) {
  const job = jobs.get(job_id); if (job) {
    if ((project_id !== undefined && project_id !== job.project_id) || (mission_id !== undefined && mission_id !== job.mission_id)) throw new ToolError('mission_scope_mismatch', 'Mission job does not belong to the requested project and mission'); if (TERMINAL.has(job.state) && job.settled) await job.settled;
    return {job_id, project_id: job.project_id, mission_id: job.mission_id, status: job.state, iteration: job.iteration, max_iterations: job.max_iterations, ...(job.reason ? {reason: job.reason} : {}), ...(job.resumed_as ? {resumed_as: job.resumed_as} : {}), ...(job.dag ? {dag: dagSummary(job.dag)} : {}), ...(job.failed_nodes ? {failed_nodes: job.failed_nodes} : {})};
  }
  const mission = project_id && mission_id ? await memory.getMission(project_id, mission_id) : null;
  const historicalJob = mission?.job_history?.find(item => item.job_id === job_id);
  if (historicalJob) return {job_id, project_id, mission_id, status: historicalJob.state, iteration: historicalJob.iteration, persisted: true,
    ...(historicalJob.reason ? {reason: historicalJob.reason} : {}), ...(historicalJob.superseded_by ? {resumed_as: historicalJob.superseded_by} : {})};
  const persistedJob = mission?.job_state?.job_id === job_id ? mission.job_state : null;
  const persistedQueue = mission?.job_queue?.job_id === job_id ? mission.job_queue : null;
  const loop = mission?.loop_state?.job_id === job_id ? mission.loop_state : null;
  if (!loop) {
    if (!persistedJob && !persistedQueue) throw new ToolError('job_not_found', 'Mission job was not found in this process; pass project_id and mission_id to read persisted state');
    return {job_id, project_id, mission_id, status: 'orphaned', iteration: persistedJob?.iteration ?? 0, persisted: true,
      effect_outcome: 'unknown', reconciliation_required: true, reason: 'mission_records_incomplete'};
  }
  const status = ['running', 'queued', 'iteration_completed'].includes(loop.status) ? 'orphaned' : loop.status;
  const queuedBeforeDispatch = loop.status === 'queued' && persistedJob?.state === 'queued' &&
    ['queued', 'claimed'].includes(persistedQueue?.state);
  return {job_id, project_id, mission_id, status, iteration: loop.iteration, persisted: true,
    ...(loop.reason ? {reason: loop.reason} : {}),
    ...(loop.dag ? {dag: loop.dag} : {}), ...(Array.isArray(loop.failed_nodes) ? {failed_nodes: loop.failed_nodes} : {}),
    ...(status === 'orphaned' ? {effect_outcome: queuedBeforeDispatch ? 'not_dispatched' : 'unknown',
      reconciliation_required: !queuedBeforeDispatch} : {})};
}

/** Returns the project boundary for a running in-process job without exposing job details. */
export function missionProject(jobId) {
  return jobs.get(jobId)?.project_id || null;
}

export function missionScope(jobId) {
  const job = jobs.get(jobId);
  return job ? {project_id: job.project_id, mission_id: job.mission_id, requires_lease: Boolean(job.externalFence)} : null;
}

export async function assertMissionJobLease(cfg, jobId, leaseToken) {
  const scope = missionScope(jobId);
  if (!scope) return null;
  if (scope.requires_lease && !leaseToken) throw new ToolError('mission_lease_denied', 'this mission job requires its live lease token');
  await assertLease(cfg, {...scope, lease_token: leaseToken});
  return scope;
}

/** Active or paused in-process jobs within an authorized erasure scope. */
export function missionJobsForScope(projectId, missionId) {
  return [...jobs.values()].filter(job => job.project_id === projectId &&
    (missionId === undefined || job.mission_id === missionId) && !TERMINAL.has(job.state))
    .map(job => ({mission_id: job.mission_id, status: job.state}));
}

export function missionPause(id) {
  const job = get(id);
  if (ACTIVE.has(job.state)) job.pauseRequested = true;
  return {job_id: id, status: job.state, pause_requested: job.pauseRequested};
}

export async function missionCancel(memory, id, options = {}) {
  const job = get(id);
  if (shuttingDown && job.state === 'paused') {
    throw new ToolError('runtime_shutting_down', 'The runtime is stopping and cannot start a paused-job write');
  }
  return trackJobWork(job, cancelJob(memory, id, options));
}

async function cancelJob(memory, id, {fence_token, external_fence = false, withLeaseGuard} = {}) {
  const job = get(id);
  if (ACTIVE.has(job.state)) job.controller.abort(new DOMException('Cancelled', 'AbortError'));
  else if (job.state === 'paused') {
    job.state = 'cancelling';
    let acquiredFence = false;
    try {
      await job.settled;
      const commit = async () => {
        if (job.externalFence) {
          if (!external_fence || !fence_token) {
            throw new ToolError('mission_lease_denied', 'the active mission lease token is required to cancel this job');
          }
          // The lease guard revalidates the current owner after the wait. This also lets a new
          // owner cancel a paused job after an authorized lease handoff.
          const mission = await memory.getMission(job.project_id, job.mission_id);
          job.fence = missionFenceForToken(mission, fence_token);
          if (!job.fence) throw new ToolError('mission_lease_lost', 'the active mission fence is unavailable');
          job.fenceToken = fence_token;
          await saveLoop(memory, job, {status: 'cancelled', reason: 'cancelled', finished_at: now()});
          return;
        }
        if (job.fence) {
          job.fenceToken = crypto.randomUUID();
          const renewed = await claimMissionFence(memory, job.project_id, job.mission_id, job.fenceToken,
            new Date(Date.now() + 60_000).toISOString());
          job.fence = {epoch: renewed.epoch, token: job.fenceToken};
          acquiredFence = true;
        }
        await saveLoop(memory, job, {status: 'cancelled', reason: 'cancelled', finished_at: now()}, {releaseFence: Boolean(job.fence)});
      };
      if (job.externalFence) {
        if (!withLeaseGuard) throw new ToolError('mission_lease_denied', 'external lease cancellation requires serialized lease validation');
        await withLeaseGuard(commit);
      } else await commit();
    } catch (error) {
      job.state = 'paused';
      if (acquiredFence && !job.persistenceError && !job.fenceError) {
        try { await releaseJobFence(memory, job); }
        catch (fenceError) { throw new AggregateError([error, fenceError], 'Mission cancellation and fence release failed'); }
      }
      throw error;
    }
    job.state = 'cancelled';
    job.reason = 'cancelled';
  }
  return {job_id: id, status: ACTIVE.has(job.state) ? 'cancelling' : job.state};
}

export async function missionResume(deps, id, options = {}) {
  const job = get(id);
  return trackJobWork(job, resumeJob(deps, id, options));
}

async function resumeJob(deps, id, {fence_token, external_fence = false} = {}) {
  const old = get(id);
  if (old.state !== 'paused') throw new ToolError('job_not_paused', 'Mission job is not paused');
  if (!old.nodes && old.providerCallLimit !== undefined) {
    throw new ToolError('mission_swarm_resume_unsupported', 'Limited swarm resume requires durable iteration and budget lineage');
  }
  old.state = 'resuming';
  try {
    await old.settled;
    const lineage = old.nodes && (old.resumeLineage || old.idempotency) ? nextResumeLineage(old, old.id) : undefined;
    const started = await launch(deps, {...old, id: `job-${crypto.randomUUID()}`, state: 'queued', resumed: true,
      persistedResume:undefined, ...(lineage ? {resumeLineage:lineage, idempotency:undefined,
        providerCallCount:countDagDispatches(old.dag)} : {}),
      resumes_job_id: old.id, started_at: now(), persistedJobState: undefined, queued_at: undefined, executionStartedAt: undefined,
      fenceToken: external_fence ? fence_token : undefined, externalFence: Boolean(external_fence && fence_token), controller: new AbortController(), pauseRequested: false});
    old.state = 'resumed';
    old.resumed_as = started.job_id;
    return started;
  } catch (error) {
    old.state = 'paused';
    throw error;
  }
}

export function missionResumePersisted(deps, args) {
  return resumePersistedMission(deps, args, {jobs, launch, now});
}
