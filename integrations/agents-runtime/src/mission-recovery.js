import crypto from 'node:crypto';
import {retryRecoverySnapshot} from './mission-retry-recovery-snapshot.js';
import {validateQueuedSwarmBudget} from './mission-swarm-queue-recovery.js';
import {ToolError} from './errors.js';
import {planHash} from './mission-dag.js';
import {assertMissionFence, claimMissionFence, releaseMissionFence} from './mission-fencing.js';
import {assertJobTransition} from './mission-job-state.js';
import {validateQueuedMissionTaskRedrive} from './mission-task-reconciliation.js';
import {assertNoActiveMissionReservations, closePreparedRedriveProviderAttempts, validatePreDispatchMissionTaskRedriveRecovery} from './mission-task-redrive-recovery.js';

export const JOB_TRANSITION_LIMIT = 10_000;
const RECOVERY_BLOCKING_ERRORS = new Set(['invalid_plan', 'invalid_job_transition', 'memory_integrity',
  'mission_queue_spec_invalid', 'mission_queue_payload_too_large', 'mission_reconciliation_required', 'mission_redrive_recovery_invalid',
  'job_history_full', 'job_transition_history_full']);
const recovering = new Set();
const now = () => new Date().toISOString();

export function missionLifecycleForDag(job, current, dagPatch, validateMissionQueueSpec) {
  const dagState = dagPatch.dag_state || current.dag_state;
  const taskState = dagPatch.task_state || current.task_state;
  const dagNodes = dagState?.nodes;
  const hasRetry = Boolean(dagNodes && job.nodes?.some(node => dagNodes[node.id]?.status === 'retry_wait'));
  const hasRunning = Boolean(dagNodes && job.nodes?.some(node => dagNodes[node.id]?.status === 'running'));
  const retryContext = current.job_queue?.state === 'retry_wait' || current.job_queue?.retry_recovery || job.recoveryClaimed;
  const taskNodes = taskState?.tasks || {};
  const hasReadyDispatch = Boolean(dagNodes && job.nodes?.some(node => dagNodes[node.id]?.status === 'pending' &&
    taskNodes[node.id]?.state === 'ready' && node.depends_on.every(id => dagNodes[id]?.status === 'done')));
  if (job.redriveRecovered && job.redrive && hasRunning && current.job_state?.state === 'running' &&
      current.task_state?.tasks?.[job.redrive.task_id]?.attempt_id === job.redriveRecoveryAttemptId) {
    validatePreDispatchMissionTaskRedriveRecovery(current, job.redrive, job.id, job.nodes, {expectedFence: job.fence});
    const task = taskNodes[job.redrive.task_id];
    const started = (dagPatch.task_attempts || []).filter(event => event.job_id === job.id && event.task_id === job.redrive.task_id &&
      event.generation === job.redrive.next_generation && event.status === 'started' && event.attempt === task?.attempts &&
      event.attempt_id !== current.task_state?.tasks?.[job.redrive.task_id]?.attempt_id);
    if (task?.state !== 'running' || task.generation !== job.redrive.next_generation ||
        task.attempt_id === current.task_state?.tasks?.[job.redrive.task_id]?.attempt_id || started.length !== 1 ||
        started[0].attempt_id !== task.attempt_id) {
      throw new ToolError('mission_redrive_recovery_invalid', 'Pre-dispatch recovery did not create exactly one fresh fenced task attempt');
    }
    const at = now();
    return {job_state: {...current.job_state, updated_at: at, lease_epoch: job.fence?.epoch},
      loop_state: {...current.loop_state, updated_at: at},
      job_queue: {...current.job_queue, recoverable: true, spec: job.queueSpec, updated_at: at}};
  }
  if (job.redrive && hasRunning && current.job_state?.state === 'queued') {
    validateQueuedMissionTaskRedrive(current, job.redrive, job.id, job.nodes);
    const task = taskNodes[job.redrive.task_id];
    const started = (dagPatch.task_attempts || []).filter(event => event.job_id === job.id && event.task_id === job.redrive.task_id &&
      event.generation === job.redrive.next_generation && event.status === 'started');
    if (task?.state !== 'running' || task.generation !== job.redrive.next_generation ||
        task.attempt_id === job.redrive.task_attempt_id || started.length !== 1 || started[0].attempt_id !== task.attempt_id ||
        started[0].plan_hash !== job.plan_hash) {
      throw new ToolError('mission_redrive_recovery_invalid', 'First redrive checkpoint does not contain exactly one fresh fenced task attempt');
    }
    const at = now();
    const transitions = current.job_transitions || [];
    if (!Array.isArray(transitions) || transitions.length >= JOB_TRANSITION_LIMIT) {
      throw new ToolError('job_transition_history_full', 'Job transition history is full; redrive dispatch is refused');
    }
    const jobState = {...current.job_state, state: 'running', updated_at: at, started_at: job.executionStartedAt || at,
      lease_epoch: job.fence?.epoch};
    const loopState = {...current.loop_state, status: 'running', plan_hash: job.plan_hash, updated_at: at,
      started_at: job.executionStartedAt || at};
    const queue = {...current.job_queue, state: 'running', recoverable: true, spec: job.queueSpec, updated_at: at};
    job.persistedJobState = 'running';
    return {job_state: jobState, loop_state: loopState, job_queue: queue,
      job_transitions: [...transitions, {schema: 1, transition_id: crypto.randomUUID(), job_id: job.id,
        from_state: 'queued', to_state: 'running', actor: 'mission_manager', reason: 'redrive_dispatch_admitted',
        occurred_at: at, mission_sequence: (current.sequence || 0) + 1}]};
  }
  if (!retryContext && (hasRunning || hasReadyDispatch)) return {};
  if (!hasRetry && !((hasRunning || hasReadyDispatch) && retryContext)) return {};
  if (!job.plan_hash || !job.nodes || !job.queueSpec || current.job_queue?.job_id !== job.id ||
      current.job_state?.job_id !== job.id || current.loop_state?.job_id !== job.id ||
      current.job_state.plan_hash !== job.plan_hash || current.loop_state.plan_hash !== job.plan_hash ||
      !jsonEqual(current.job_queue.spec, job.queueSpec)) {
    throw new ToolError('mission_retry_lifecycle_invalid', 'DAG retry lifecycle does not match the admitted job and immutable queue spec');
  }
  if (!Array.isArray(dagPatch.task_attempts)) {
    if (hasRetry) throw new ToolError('mission_retry_evidence_missing', 'DAG retry lifecycle requires the complete resulting task_attempts snapshot');
  }
  const taskAttempts = dagPatch.task_attempts || current.task_attempts;
  const providerEvents = Array.isArray(dagPatch.provider_attempt_events) ? dagPatch.provider_attempt_events : current.provider_attempt_events;
  if (!dagNodes || job.nodes.some(node => !dagNodes[node.id])) {
    throw new ToolError('mission_retry_lifecycle_invalid', 'DAG retry lifecycle has an incomplete node snapshot');
  }
  if (hasRunning || (hasReadyDispatch && retryContext)) {
    if (!retryContext) throw new ToolError('mission_retry_lifecycle_invalid', 'A retry dispatch lacks a persisted retry claim');
    const at = now();
    const jobState = {...current.job_state, state: 'running', updated_at: at, lease_epoch: job.fence?.epoch};
    const loopState = {...current.loop_state, status: 'running', plan_hash: job.plan_hash, updated_at: at};
    const queue = {...current.job_queue, state: 'running', recoverable: true, spec: job.queueSpec, updated_at: at};
    delete queue.retry_recovery;
    delete queue.recovery_claim;
    const transitions = current.job_transitions || [];
    const additions = [];
    if (current.job_state.state !== 'running') {
      if (!Array.isArray(transitions) || transitions.length >= JOB_TRANSITION_LIMIT) {
        throw new ToolError('job_transition_history_full', 'Mission job transition history is full; retry dispatch is refused');
      }
      additions.push({schema: 1, transition_id: crypto.randomUUID(), job_id: job.id,
        from_state: current.job_state.state, to_state: 'running', actor: 'mission_manager', reason: 'retry_promoted',
        occurred_at: at, mission_sequence: (current.sequence || 0) + 1});
    }
    job.persistedJobState = 'running';
    return {job_state: jobState, loop_state: loopState, job_queue: queue,
      ...(additions.length ? {job_transitions: [...transitions, ...additions]} : {})};
  }
  if (!hasRetry) return {};

  const view = {...current, ...dagPatch, dag_state: dagState, task_state: taskState,
    task_attempts: taskAttempts, provider_attempt_events: providerEvents,
    job_state: {...current.job_state, state: 'retry_wait'},
    loop_state: {...current.loop_state, status: 'retry_wait', plan_hash: job.plan_hash},
    job_queue: {...current.job_queue, state: 'retry_wait', recoverable: true, spec: job.queueSpec,
      retry_recovery: {schema: 1, spec: job.queueSpec, plan_hash: job.plan_hash,
        checkpoint_version: taskState?.checkpoint_version,
        next_attempt_at: job.nodes.filter(node => dagNodes[node.id]?.status === 'retry_wait')
          .map(node => dagNodes[node.id].next_attempt_at).sort().at(-1)}}};
  if (!retryRecoverySnapshot(view, job.project_id, job.mission_id, validateMissionQueueSpec, {requireDue: false})) {
    throw new ToolError('mission_retry_evidence_invalid', 'DAG retry_wait was refused because its lifecycle evidence is missing or inconsistent');
  }
  const at = now();
  const previousState = current.job_state.state;
  assertJobTransition(previousState, 'retry_wait');
  const transitions = current.job_transitions || [];
  if (!Array.isArray(transitions) || (previousState !== 'retry_wait' && transitions.length >= JOB_TRANSITION_LIMIT)) {
    throw new ToolError('job_transition_history_full', 'Mission job transition history is full; safe retry state cannot be persisted');
  }
  job.persistedJobState = 'retry_wait';
  return {job_state: {...current.job_state, state: 'retry_wait', updated_at: at},
    loop_state: {...current.loop_state, status: 'retry_wait', plan_hash: job.plan_hash, updated_at: at},
    job_queue: {...current.job_queue, state: 'retry_wait', recoverable: true, spec: job.queueSpec,
      retry_recovery: view.job_queue.retry_recovery, updated_at: at},
    ...(previousState !== 'retry_wait' ? {job_transitions: [...transitions, {schema: 1, transition_id: crypto.randomUUID(), job_id: job.id,
      from_state: previousState, to_state: 'retry_wait', actor: 'mission_manager', reason: 'safe_retry_wait',
      occurred_at: at, mission_sequence: (current.sequence || 0) + 1}]} : {})};
}

/** Recover only jobs whose durable queue record proves provider dispatch has not started. */
export async function recoverQueuedMissions(deps, {jobs, launch, validateMissionQueueSpec}) {
  const memory = deps.memory;
  const result = {scanned: 0, started: 0, busy: 0, blocked: 0, expired: 0};
  for (const project_id of await memory.listProjects()) {
    for (const mission_id of await memory.listMissions(project_id)) {
      // Admission is enforced under the memory store's lock by launch. The
      // process-wide job registry can contain jobs belonging to other stores.
      const mission = await memory.getMission(project_id, mission_id);
      // Limited DAG recovery has its own lineage requirements. Suppress that
      // path only for an admitted DAG, allowing a swarm with injected nodes
      // to reach the mode-mismatch rejection below.
      const queue = mission?.job_queue?.spec?.nodes !== undefined && mission.job_queue.spec.provider_call_limit !== undefined &&
        mission.job_state?.plan_hash !== undefined
        ? null : mission?.job_queue;
      if (queue?.state === 'running' && queue.spec?.redrive && mission.job_state?.job_id === queue.job_id &&
          mission.job_state.state === 'running' && !jobs.has(queue.job_id)) {
        result.scanned++;
        const key = `${project_id}\0${mission_id}\0${queue.job_id}`;
        if (recovering.has(key)) continue;
        recovering.add(key);
        let claimedFence;
        try {
          const spec = queue.spec;
          const nodes = validateMissionQueueSpec(spec);
          validatePreDispatchMissionTaskRedriveRecovery(mission, spec.redrive, queue.job_id, nodes);
          await assertNoActiveMissionReservations(memory, project_id, mission_id);
          const cfg = deps.router?.cfg || {};
          const leaseMs = Math.min(3_600_000, Math.max(300_000, cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000));
          const fenceToken = crypto.randomUUID();
          claimedFence = await claimMissionFence(memory, project_id, mission_id, fenceToken, new Date(Date.now() + leaseMs).toISOString());
          const recoveryFence = {epoch: claimedFence.epoch, token: fenceToken};
          const fencedMission = await memory.getMission(project_id, mission_id);
          validatePreDispatchMissionTaskRedriveRecovery(fencedMission, spec.redrive, queue.job_id, nodes, {expectedFence: recoveryFence});
          await assertNoActiveMissionReservations(memory, project_id, mission_id);
          await closePreparedRedriveProviderAttempts(memory, fencedMission, queue.job_id, recoveryFence);
          await launch(deps, {nodes, plan_hash: spec.plan_hash, resume_plan: true, redrive: spec.redrive, redriveRecovered: true,
            redriveRecoveryAttemptId: mission.task_state.tasks[spec.redrive.task_id].attempt_id,
            id: queue.job_id, project_id, mission_id, goal: spec.goal, roles: spec.roles, routing_strategy: spec.routing_strategy,
            acceptance_criteria: spec.acceptance_criteria, max_iterations: spec.max_iterations, deadline_at: spec.deadline_at,
            iteration: 0, repeats: 0, state: 'running', started_at: queue.queued_at, queued_at: queue.queued_at,
            persistedJobState: 'running', recoveryQueueSpec: spec, recoveryClaimed: true, fenceToken,
            fence: recoveryFence,
            controller: new AbortController(), pauseRequested: false});
          result.started++;
        } catch (error) {
          if (error instanceof ToolError && ['mission_busy', 'mission_jobs_busy', 'mission_recovery_cas_conflict', 'mission_lease_lost'].includes(error.code)) result.busy++;
          else {
            let blocked = false;
            await memory.mutateMission(project_id, mission_id, current => {
              const sameAttempt = claimedFence
                ? current.lease_fence?.epoch === claimedFence.epoch && current.lease_fence.released === true
                : current.sequence === mission.sequence;
              if (!sameAttempt || current.job_queue?.job_id !== queue.job_id || current.job_queue.state !== 'running' ||
                  current.job_state?.job_id !== queue.job_id || current.job_state.state !== 'running' ||
                  !jsonEqual(current.job_queue.spec, queue.spec)) return current;
              blocked = true;
              return {...current, job_queue: {...current.job_queue, state: 'recovery_blocked',
                reason: error instanceof ToolError ? error.code : 'recovery_error', updated_at: now()},
                sequence: (current.sequence || 0) + 1, updated_at: now()};
            }).catch(() => undefined);
            if (blocked) result.blocked++;
            else result.busy++;
          }
        } finally { recovering.delete(key); }
        continue;
      }
      if (queue && (queue.state === 'retry_wait' || (queue.state === 'claimed' && queue.retry_recovery !== undefined))) {
        result.scanned++;
        if (jobs.has(queue.job_id)) continue;
        const key = `${project_id}\0${mission_id}\0${queue.job_id}`;
        if (recovering.has(key)) continue;
        recovering.add(key);
        try {
          const snapshot = retryRecoverySnapshot(mission, project_id, mission_id, validateMissionQueueSpec);
          if (!snapshot) {
            const fenceExpiry = Date.parse(mission.lease_fence?.expires_at);
            const liveFence = mission.lease_fence && mission.lease_fence.released !== true &&
              (!Number.isFinite(fenceExpiry) || fenceExpiry > Date.now());
            if (liveFence) { result.busy++; continue; }
            if (expiredRetryDeadline(mission, queue)) {
              const terminalized = await markRetryDeadlineExceeded(memory, mission, project_id, mission_id, queue);
              if (terminalized) { result.expired++; continue; }
            }
            await memory.mutateMission(project_id, mission_id, current => {
              if (current.sequence !== mission.sequence || !jsonEqual(current.job_queue, queue)) return current;
              const at = now();
              return {...current, job_queue: {...current.job_queue, state: 'recovery_blocked',
                reason: 'retry_recovery_validation_failed', updated_at: at}, sequence: current.sequence + 1, updated_at: at};
            });
            result.blocked++;
            continue;
          }
          const cfg = deps.router?.cfg || {};
          const leaseMs = Math.min(3_600_000, Math.max(300_000, cfg.missionDeadlineMs || cfg.delegateDeadlineMs || 3_600_000));
          await recoverRetryWait(deps, snapshot, leaseMs, launch, validateMissionQueueSpec);
          result.started++;
        } catch (error) {
          if (error instanceof ToolError && ['mission_busy', 'mission_recovery_cas_conflict', 'mission_lease_lost'].includes(error.code)) {
            result.busy++;
          } else if (error instanceof ToolError && RECOVERY_BLOCKING_ERRORS.has(error.code)) {
            result.blocked++;
          } else result.busy++;
        } finally { recovering.delete(key); }
        continue;
      }
      if (!queue || !['queued', 'claimed'].includes(queue.state) || mission.job_state?.job_id !== queue.job_id ||
          mission.job_state?.state !== 'queued') continue;
      result.scanned++;
      if (queue.recoverable !== true || !queue.spec || jobs.has(queue.job_id)) continue;
      // A live owner may still be admitting this job in another process.
      if ((queue.spec.provider_call_limit !== undefined || mission.job_state?.provider_call_limit !== undefined) && mission.lease_fence?.released !== true &&
          Date.parse(mission.lease_fence?.expires_at) > Date.now()) { result.busy++; continue; }
      const key = `${project_id}\0${mission_id}\0${queue.job_id}`;
      if (recovering.has(key)) continue;
      recovering.add(key);
      try {
        const spec = queue.spec;
        const nodes = validateMissionQueueSpec(spec);
        if (nodes && planHash(nodes) !== spec.plan_hash) {
          result[await blockQueuedRecovery(memory, project_id, mission_id, mission, queue, 'plan_hash_mismatch') ? 'blocked' : 'busy']++;
          continue;
        }
        validateQueuedSwarmBudget(mission, queue, {project_id, mission_id});
        if (spec.redrive) validateQueuedMissionTaskRedrive(mission, spec.redrive, queue.job_id, nodes);
        await launch(deps, {...(nodes ? {nodes, plan_hash: spec.plan_hash, resume_plan: spec.resume_plan === true} : {}),
          ...(spec.redrive ? {redrive: spec.redrive} : {}),
          ...(spec.nodes === undefined && spec.provider_call_limit !== undefined ? {providerCallLimit: spec.provider_call_limit, providerCallCount: 0, idempotency: mission.job_state.idempotency,
            recoverySwarmSnapshot: {project_id, mission_id, job_queue: queue, job_state: mission.job_state, loop_state: mission.loop_state}, recoveryQueueSpec: spec} : {}),
          id: queue.job_id, project_id, mission_id, goal: spec.goal, roles: spec.roles, routing_strategy: spec.routing_strategy,
          acceptance_criteria: spec.acceptance_criteria, max_iterations: spec.max_iterations, deadline_at: spec.deadline_at, iteration: 0, repeats: 0,
          state: 'queued', started_at: queue.queued_at, queued_at: queue.queued_at, persistedJobState: 'queued',
          claimingQueued: true, controller: new AbortController(), pauseRequested: false});
        result.started++;
      } catch (error) {
        if (!(error instanceof ToolError) || !RECOVERY_BLOCKING_ERRORS.has(error.code)) result.busy++;
        else {
          const blocked = await blockQueuedRecovery(memory, project_id, mission_id, mission, queue, error.code).catch(() => false);
          result[blocked ? 'blocked' : 'busy']++;
        }
      } finally { recovering.delete(key); }
    }
  }
  return result;
}

function jsonEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
async function blockQueuedRecovery(memory, project_id, mission_id, mission, queue, reason) {
  const updated = await memory.mutateMission(project_id, mission_id, current =>
    current.sequence !== mission.sequence || !jsonEqual(current.job_queue, queue) || !jsonEqual(current.job_state, mission.job_state)
      ? current : ({...current, job_queue: {...current.job_queue, state: 'recovery_blocked', reason, updated_at: now()},
        sequence: (current.sequence || 0) + 1, updated_at: now()}));
  return updated.sequence === (mission.sequence || 0) + 1 && updated.job_queue?.state === 'recovery_blocked';
}
function expiredRetryDeadline(mission, queue) {
  const envelope = queue?.retry_recovery;
  const deadline = envelope?.spec?.deadline_at;
  return queue?.recoverable === true && envelope?.schema === 1 && queue.spec && jsonEqual(queue.spec, envelope.spec) &&
    typeof deadline === 'string' && Number.isFinite(Date.parse(deadline)) && new Date(deadline).toISOString() === deadline &&
    Date.parse(deadline) <= Date.now() && mission?.job_state?.job_id === queue.job_id && mission.job_state.state === 'retry_wait' &&
    mission.loop_state?.job_id === queue.job_id && mission.loop_state.status === 'retry_wait' &&
    mission.job_state.plan_hash === envelope.plan_hash && mission.loop_state.plan_hash === envelope.plan_hash &&
    mission.loop_state.deadline_at === deadline;
}

async function markRetryDeadlineExceeded(memory, snapshot, projectId, missionId, queue) {
  let terminalized = false;
  await memory.mutateMission(projectId, missionId, current => {
    const fence = current.lease_fence;
    const fenceLive = fence && fence.released !== true && Number.isFinite(Date.parse(fence.expires_at)) && Date.parse(fence.expires_at) > Date.now();
    if (fenceLive || current.sequence !== snapshot.sequence || !jsonEqual(current.job_queue, queue) ||
        !expiredRetryDeadline(current, queue) || !Array.isArray(current.job_transitions || [])) return current;
    const transitions = current.job_transitions || [];
    if (transitions.length >= JOB_TRANSITION_LIMIT) return current;
    assertJobTransition(current.job_state.state, 'deadline_exceeded');
    const at = now();
    const nextQueue = {...current.job_queue, state: 'deadline_exceeded', recoverable: false, reason: 'deadline_exceeded', updated_at: at};
    delete nextQueue.spec;
    delete nextQueue.retry_recovery;
    delete nextQueue.recovery_claim;
    terminalized = true;
    return {...current,
      job_state: {...current.job_state, state: 'deadline_exceeded', reason: 'deadline_exceeded', finished_at: at, updated_at: at},
      loop_state: {...current.loop_state, status: 'deadline_exceeded', reason: 'deadline_exceeded', finished_at: at, updated_at: at},
      job_queue: nextQueue,
      job_transitions: [...transitions, {schema: 1, transition_id: crypto.randomUUID(), job_id: queue.job_id,
        from_state: current.job_state.state, to_state: 'deadline_exceeded', actor: 'mission_manager',
        reason: 'deadline_exceeded', occurred_at: at, mission_sequence: (current.sequence || 0) + 1}],
      sequence: (current.sequence || 0) + 1, updated_at: at};
  });
  return terminalized;
}

async function claimRetryRecovery(deps, snapshot, token, leaseMs, validateMissionQueueSpec) {
  const fence = await claimMissionFence(deps.memory, snapshot.projectId, snapshot.missionId, token,
    new Date(Date.now() + leaseMs).toISOString());
  const recoveryId = crypto.createHash('sha256').update(`${snapshot.jobId}\0${snapshot.envelope.plan_hash}\0${snapshot.envelope.checkpoint_version}\0${snapshot.retries.map(item => item.task_attempt_id).join(',')}`).digest('hex');
  let claimed;
  try {
    if (fence.epoch !== snapshot.priorEpoch + 1) throw new ToolError('mission_recovery_cas_conflict', 'A retry recovery claim did not acquire exactly the next fencing epoch');
    claimed = await deps.memory.mutateMission(snapshot.projectId, snapshot.missionId, current => {
      assertMissionFence(current, {epoch: fence.epoch, token});
      const fresh = retryRecoverySnapshot(current, snapshot.projectId, snapshot.missionId, validateMissionQueueSpec, {allowFencedTakeover: true});
      if (current.sequence !== snapshot.sequence + 1 || !fresh || fresh.jobId !== snapshot.jobId ||
          fresh.envelopeHash !== snapshot.envelopeHash || !jsonEqual(current.job_queue, snapshot.queue) ||
          !jsonEqual(current.job_state, snapshot.jobState) || !jsonEqual(current.loop_state, snapshot.loopState) ||
          !jsonEqual(current.dag_state, snapshot.dagState) || !jsonEqual(current.task_state, snapshot.taskState) ||
          !jsonEqual(fresh.retries, snapshot.retries) || fresh.evidenceHash !== snapshot.evidenceHash ||
          Date.parse(snapshot.envelope.spec.deadline_at) <= Date.now()) {
        throw new ToolError('mission_recovery_cas_conflict', 'Persisted retry state changed between scan and fenced claim');
      }
      const at = now();
      return {...current, job_queue: {...current.job_queue, state: 'claimed',
        recovery_claim: {schema: 1, recovery_id: recoveryId, lease_epoch: fence.epoch,
          checkpoint_version: snapshot.envelope.checkpoint_version,
          task_attempt_ids: snapshot.retries.map(item => item.task_attempt_id), claimed_at: at}, updated_at: at},
      sequence: current.sequence + 1, updated_at: at};
    });
  } catch (error) {
    await releaseMissionFence(deps.memory, snapshot.projectId, snapshot.missionId, token).catch(() => undefined);
    throw error;
  }
  return {fence: {epoch: fence.epoch, token}, claimed};
}

async function recoverRetryWait(deps, snapshot, leaseMs, launch, validateMissionQueueSpec) {
  const token = crypto.randomUUID();
  const {fence} = await claimRetryRecovery(deps, snapshot, token, leaseMs, validateMissionQueueSpec);
  return launch(deps, {nodes: snapshot.nodes, plan_hash: snapshot.envelope.plan_hash, resume_plan: true,
    id: snapshot.jobId, project_id: snapshot.projectId, mission_id: snapshot.missionId,
    goal: snapshot.envelope.spec.goal, roles: snapshot.envelope.spec.roles,
    routing_strategy: snapshot.envelope.spec.routing_strategy, acceptance_criteria: snapshot.envelope.spec.acceptance_criteria,
    max_iterations: snapshot.envelope.spec.max_iterations, iteration: 0, repeats: 0, state: 'running',
    started_at: snapshot.loopState.started_at || snapshot.queue.queued_at || now(), queued_at: snapshot.queue.queued_at,
    persistedJobState: 'retry_wait', controller: new AbortController(), pauseRequested: false,
    deadline_at: snapshot.envelope.spec.deadline_at, recoveryQueueSpec: snapshot.envelope.spec,
    recoveryClaimed: true, fenceToken: token, fence});
}
