import {MAX_PROVIDER_DISPATCHES_PER_TASK} from './constants.js';
import {validateAcpStagedChanges} from './acp-staged-proposal.js';
import {validateAcpRouteEscalation, validateRouteAttemptEvents} from './mission-dag-support.js';

export function initialDagState(nodes, persisted, hash) {
  const previous = persisted?.plan_hash === hash ? persisted.tasks || persisted.nodes || {} : {};
  return Object.fromEntries(nodes.map(n => {
    const old = previous[n.id];
    const escalationClaim = old?.escalation_claimed === true ? {escalation_claimed: true} : {};
    const providerDispatches = Number.isSafeInteger(old?.provider_dispatches) && old.provider_dispatches >= 0
      ? old.provider_dispatches : old && (old.attempts || old.attempt_count || 0) > 0 ? MAX_PROVIDER_DISPATCHES_PER_TASK : 0;
    const providerDispatchState = {provider_dispatches: providerDispatches};
    const routeAttemptState = validateRouteAttemptEvents(old?.route_attempt_events, {expectedAttemptId: old?.route_attempt_binding_id});
    const routeAttemptFields = routeAttemptState.length
      ? {route_attempt_events: routeAttemptState, route_attempt_binding_id: old.route_attempt_binding_id} : {};
    const legacy = {done: 'succeeded', running: 'uncertain'};
    const oldStatus = old?.state === 'running' ? 'uncertain' : old?.state || legacy[old?.status] || old?.status;
    const succeeded = oldStatus === 'succeeded';
    if (succeeded) return [n.id, {title: n.title, role: n.role, depends_on: n.depends_on, status: 'done',
      attempts: old.attempts || old.attempt_count || 0, generation: old.generation || 1,
      ...escalationClaim, ...providerDispatchState, ...routeAttemptFields,
      ...(old.staged_changes !== undefined ? {staged_changes: validateAcpStagedChanges(old.staged_changes)} : {}),
      ...(old.acp_route_escalation ? {acp_route_escalation: validateAcpRouteEscalation(old.acp_route_escalation)} : {}),
      ...(old.acp_route_escalation ? {acp_route_attempt_count: 2} : {}),
      ...(old.output !== undefined ? {output: old.output} : {}), ...(old.provider ? {provider: old.provider} : {}), ...(old.model ? {model: old.model} : {}),
      ...(old.structured_output !== undefined ? {structured_output: old.structured_output} : {}),
      ...(old.finished_at ? {finished_at: old.finished_at} : {})}];
    if (oldStatus === 'retry_wait') {
      const nextAttempt = Date.parse(old.next_attempt_at || '');
      const attempts = Number(old.attempts ?? old.attempt_count);
      if (!Number.isFinite(nextAttempt) || old.attempt_effect_outcome !== 'failed_before_effect' ||
          old.attempt_status !== 'error_returned' || typeof old.attempt_id !== 'string' || !old.attempt_id ||
          !Number.isInteger(attempts) || attempts < 1 || attempts >= n.max_attempts) return [n.id, {title: n.title, role: n.role, depends_on: n.depends_on, status: 'failed',
        attempts: Number.isInteger(attempts) && attempts >= 0 ? attempts : 0, generation: old.generation || 1, ...escalationClaim, ...providerDispatchState, error: 'retry_evidence_invalid'}];
      return [n.id, {title: n.title, role: n.role, depends_on: n.depends_on, status: 'retry_wait',
        attempts, generation: old.generation || 1, attempt_id: old.attempt_id, attempt_status: old.attempt_status,
        ...escalationClaim, ...providerDispatchState, ...routeAttemptFields,
        next_attempt_at: new Date(nextAttempt).toISOString(),
        ...(old.attempt_effect_outcome === 'failed_before_effect' ? {attempt_effect_outcome: old.attempt_effect_outcome} : {}),
        ...(old.error ? {error: old.error} : {})}];
    }
    const terminal = ['failed', 'skipped', 'uncertain', 'dead_letter', 'cancelled'].includes(oldStatus);
    if (terminal) return [n.id, {title: n.title, role: n.role, depends_on: n.depends_on, status: oldStatus,
      attempts: old.attempts || old.attempt_count || 0, generation: old.generation || 1,
      ...escalationClaim, ...providerDispatchState, ...routeAttemptFields,
      ...(old.error ? {error: old.error} : oldStatus === 'uncertain' ? {error: 'effect_outcome_unknown'} : {}),
      ...(old.finished_at ? {finished_at: old.finished_at} : {})}];
    return [n.id, {title: n.title, role: n.role, depends_on: n.depends_on, status: 'pending',
      attempts: old ? (old.attempts || old.attempt_count || 0) : 0, generation: old?.generation || 1,
      ...escalationClaim, ...providerDispatchState, ...routeAttemptFields,
      ...(old?.error ? {error: old.error} : {})}];
  }));
}
