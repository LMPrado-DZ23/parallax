import {isDeepStrictEqual} from 'node:util';
import {ToolError} from './errors.js';
import {missionIdempotencyRecord} from './mission-idempotency.js';

/** A limited swarm can only be restarted before any dispatch, with its original budget. */
export function validateQueuedSwarmBudget(mission, queue, {project_id, mission_id} = {}) {
  const limit = queue?.spec?.provider_call_limit;
  const state = mission?.job_state;
  const loop = mission?.loop_state;
  const hasLimit = limit !== undefined || state?.provider_call_limit !== undefined || loop?.provider_call_limit !== undefined;
  if (!hasLimit) return;
  // A limited DAG and a limited swarm share budget fields. A queued swarm must
  // never be promoted to a DAG, and a genuine DAG is handled by DAG recovery.
  if (queue?.spec?.nodes !== undefined) {
    throw new ToolError('mission_queue_spec_invalid', 'Limited swarm cannot be recovered as a DAG');
  }
  const events = mission?.provider_attempt_events ?? [];
  const fence = mission?.lease_fence;
  const deadline = queue?.spec?.deadline_at;
  if (typeof deadline !== 'string' || !Number.isFinite(Date.parse(deadline)) || Date.parse(deadline) <= Date.now() ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      !['queued', 'claimed'].includes(queue.state) || queue.recoverable !== true ||
      state?.job_id !== queue.job_id || state.state !== 'queued' || state.iteration !== 0 ||
      loop?.job_id !== queue.job_id || loop.status !== 'queued' || loop.iteration !== 0 ||
      !/^[a-f0-9]{64}$/.test(state.idempotency?.key_sha256 || '') ||
      !/^[a-f0-9]{64}$/.test(state.idempotency?.request_sha256 || '') ||
      state.provider_call_limit !== limit || loop.provider_call_limit !== limit ||
      state.provider_calls_used !== 0 || loop.provider_calls_used !== 0 ||
      queue.spec.redrive !== undefined || queue.spec.resume_plan !== undefined ||
      state.max_iterations !== queue.spec.max_iterations || loop.max_iterations !== queue.spec.max_iterations ||
      state.deadline_at !== deadline || loop.deadline_at !== deadline ||
      !Number.isSafeInteger(state.lease_epoch) || state.lease_epoch < 1 ||
      !Number.isSafeInteger(fence?.epoch) || fence.epoch < state.lease_epoch ||
      !/^[a-f0-9]{64}$/.test(fence.token_hash || '') || !Number.isFinite(Date.parse(fence.expires_at)) ||
      !Array.isArray(events) || events.some(event => event.job_id === queue.job_id)) {
    throw new ToolError('mission_queue_spec_invalid', 'Limited swarm queue lacks consistent pre-dispatch budget evidence');
  }
  if (!project_id || !mission_id) {
    throw new ToolError('mission_queue_spec_invalid', 'Limited swarm recovery requires its mission identity');
  }
  // The original key is deliberately not stored. A placeholder supplies only
  // the presence check; request_sha256 is independent of the key hash.
  const spec = queue.spec;
  const expected = missionIdempotencyRecord({
    idempotency_key: 'digest-reconstruction', goal: spec.goal, roles: spec.roles,
    routing_strategy: spec.routing_strategy, acceptance_criteria: spec.acceptance_criteria,
    max_iterations: spec.max_iterations, max_calls: limit,
  }, project_id, mission_id, null);
  if (state.idempotency.request_sha256 !== expected.request_sha256) {
    throw new ToolError('mission_queue_spec_invalid', 'Limited swarm recovery intent does not match its admission digest');
  }
}

export function assertQueuedSwarmBudgetUnchanged(current, snapshot) {
  validateQueuedSwarmBudget(current, current.job_queue, snapshot);
  if (!isDeepStrictEqual(current.job_queue, snapshot.job_queue) ||
      !isDeepStrictEqual(current.job_state, snapshot.job_state) ||
      !isDeepStrictEqual(current.loop_state, snapshot.loop_state)) {
    throw new ToolError('mission_queue_changed', 'Queued swarm changed before recovery could claim it');
  }
}
