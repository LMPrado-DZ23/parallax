import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {assertMissionFence} from './mission-fencing.js';
import {assertJobTransition, jobStateForLoopStatus} from './mission-job-state.js';
import {assertPersistedJobTransition} from './mission-transition-rejection.js';
import {validatePersistedResume} from './mission-resume-lineage.js';
import {authorizeMissionTaskRedrive} from './mission-task-reconciliation.js';
import {JOB_TRANSITION_LIMIT} from './mission-recovery.js';

const JOB_HISTORY_LIMIT = 5000;
const now = () => new Date().toISOString();

export const saveLoopWrite = async (memory, job, fields, {releaseFence = false} = {}) => {
  const updatedAt = now();
  const loop = {job_id: job.id, iteration: job.iteration, max_iterations: job.max_iterations, strategy: job.routing_strategy,
    ...(job.providerCallLimit !== undefined ? {provider_call_limit: job.providerCallLimit, provider_calls_used: job.providerCallCount} : {}),
    ...(job.plan_hash ? {plan_hash: job.plan_hash} : {}), ...(job.deadline_at ? {deadline_at: job.deadline_at} : {}),
    updated_at: updatedAt, ...fields};
  const state = jobStateForLoopStatus(fields.status);
  assertJobTransition(job.persistedJobState, state);
  const jobState = {schema: 1, job_id: job.id, state, iteration: job.iteration, max_iterations: job.max_iterations,
    queued_at: job.queued_at || fields.queued_at || job.started_at, started_at: fields.started_at || job.executionStartedAt,
    updated_at: updatedAt, ...(fields.finished_at ? {finished_at: fields.finished_at} : {}),
    ...(fields.reason ? {reason: fields.reason} : {}), ...(job.plan_hash ? {plan_hash: job.plan_hash} : {}),
    ...(job.deadline_at ? {deadline_at: job.deadline_at} : {}),
    ...(job.resumes_job_id ? {resumes_job_id: job.resumes_job_id} : {}),
    ...(job.resumeLineage ? {resume_lineage:{...job.resumeLineage, provider_calls_used:job.providerCallCount}} : {}),
    ...(job.providerCallLimit !== undefined ? {provider_call_limit:job.providerCallLimit, provider_calls_used:job.providerCallCount} : {}),
    ...(job.fence?.epoch ? {lease_epoch: job.fence.epoch} : {}),
    ...(job.idempotency ? {idempotency: job.idempotency} : {})};
  if (fields.started_at) job.executionStartedAt = fields.started_at;
  if (fields.queued_at) job.queued_at = fields.queued_at;
  await memory.mutateMission(job.project_id, job.mission_id, current => {
    if (job.fence) assertMissionFence(current, job.fence);
    if (!job.nodes && job.providerCallLimit !== undefined && current.job_state?.job_id === job.id &&
        (current.job_state.provider_call_limit !== job.providerCallLimit ||
         !Number.isSafeInteger(current.job_state.provider_calls_used) ||
         current.job_state.provider_calls_used > job.providerCallCount)) {
      throw new ToolError('mission_budget_invalid', 'Refusing to overwrite a newer or invalid provider call count');
    }
    const history = current.job_history || [];
    if (!Array.isArray(history)) throw new ToolError('memory_integrity', 'Persisted mission job history has an invalid shape');
    const transitions = current.job_transitions || [];
    if (!Array.isArray(transitions)) throw new ToolError('memory_integrity', 'Persisted mission job transition history has an invalid shape');
    const previous = current.job_state || (current.loop_state?.job_id ? {
      schema: 0, job_id: current.loop_state.job_id, state: jobStateForLoopStatus(current.loop_state.status),
      iteration: current.loop_state.iteration, max_iterations: current.loop_state.max_iterations,
      queued_at: current.loop_state.queued_at, started_at: current.loop_state.started_at,
      updated_at: current.loop_state.updated_at, ...(current.loop_state.reason ? {reason: current.loop_state.reason} : {})
    } : null);
    // Validate against the state read inside the same atomic mutation. The in-process
    // snapshot above is useful for early rejection, but it cannot be the CAS authority.
    const persistedState = previous?.job_id === job.id ? previous.state : undefined;
    assertPersistedJobTransition(persistedState, state);
    let archived = null;
    if (previous && previous.job_id !== job.id && !history.some(item => item.job_id === previous.job_id)) {
      if (previous.state === 'paused' && job.resumes_job_id === previous.job_id) {
        assertPersistedJobTransition(previous.state, 'superseded');
        archived = {...previous, state: 'superseded', superseded_by: job.id, updated_at: updatedAt};
      } else if (['queued', 'running', 'paused'].includes(previous.state)) {
        throw new ToolError('mission_reconciliation_required', 'An earlier nonterminal mission job must be resumed or reconciled before starting another job', {job_id: previous.job_id, state: previous.state});
      } else archived = previous;
    }
    if (archived && history.length >= JOB_HISTORY_LIMIT) {
      throw new ToolError('job_history_full', 'Mission job history reached its fixed capacity; export or continue in a new mission', {max_jobs: JOB_HISTORY_LIMIT});
    }
    const newTransitions = [];
    const missionSequence = (current.sequence || 0) + 1;
    const addTransition = (jobId, fromState, toState, reason) => {
      if (transitions.length + newTransitions.length >= JOB_TRANSITION_LIMIT) {
        throw new ToolError('job_transition_history_full', 'Mission job transition history reached its fixed capacity; export or continue in a new mission', {max_transitions: JOB_TRANSITION_LIMIT});
      }
      newTransitions.push({schema: 1, transition_id: crypto.randomUUID(), job_id: jobId,
        from_state: fromState ?? null, to_state: toState, actor: 'mission_manager',
        reason: /^[a-z0-9_.:-]{1,80}$/i.test(String(reason || '')) ? String(reason) : 'state_update',
        occurred_at: updatedAt, mission_sequence: missionSequence});
    };
    if (persistedState !== state) addTransition(job.id, persistedState, state, fields.reason || fields.status);
    if (archived?.state === 'superseded') addTransition(archived.job_id, previous.state, 'superseded', 'resume');
    const priorQueue = current.job_queue?.job_id === job.id ? current.job_queue : null;
    if (job.persistedResume && state === 'queued') {
      validatePersistedResume(current, job.persistedResume);
    }
    let queue = priorQueue;
    if (state === 'queued') {
      queue = {schema: 1, job_id: job.id, state: job.claimingQueued ? 'claimed' : 'queued',
        queued_at: job.queued_at || fields.queued_at || job.started_at, recoverable: !job.externalFence,
        ...(!job.externalFence ? {spec: job.queueSpec} : {}), ...(job.externalFence ? {reason: 'external_fence_requires_owner'} : {}),
        updated_at: updatedAt};
    } else if (priorQueue) {
      queue = {...priorQueue, state: state === 'running' ? 'running' : state, updated_at: updatedAt};
      if (!['queued', 'running', 'retry_wait'].includes(state) &&
          !(state === 'paused' && (job.idempotency || job.resumeLineage) && job.nodes && queue.recoverable)) delete queue.spec;
    }
    const patch = {loop_state: loop, job_state: jobState, ...(queue ? {job_queue: queue} : {}),
      ...(archived ? {job_history: [...history, archived]} : history.length ? {job_history: history} : {}),
      ...(transitions.length || newTransitions.length ? {job_transitions: [...transitions, ...newTransitions]} : {})};
    if (job.redrive && state === 'queued' && !job.persistedJobState) {
      const authorization = authorizeMissionTaskRedrive(current, job.redrive, job.id, job.nodes, updatedAt);
      const taskReconciliations = current.task_reconciliations || [];
      if (taskReconciliations.length >= 10_000) throw new ToolError('mission_reconciliation_ledger_full', 'Mission reconciliation history reached its fixed limit');
      patch.task_reconciliations = [...taskReconciliations, authorization];
    }
    const next = {...current, ...patch, sequence: (current.sequence || 0) + 1, updated_at: updatedAt};
    if (releaseFence && job.fence) next.lease_fence = {...current.lease_fence, released: true, expires_at: new Date(0).toISOString()};
    return next;
  });
  job.persistedJobState = state;
};
