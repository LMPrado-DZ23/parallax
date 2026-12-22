const UPDATED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const JOB_ID = /^job-[0-9a-f-]{36}$/i;
const JOB_STATES = new Set(['queued', 'running', 'retry_wait', 'paused', 'completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'superseded']);
const LOOP_TO_JOB_STATE = Object.freeze({queued: 'queued', running: 'running', iteration_completed: 'running', retry_wait: 'retry_wait', paused: 'paused',
  completed: 'completed', awaiting_acceptance: 'awaiting_acceptance', failed: 'failed', failed_safe: 'failed_safe', cancelled: 'cancelled', deadline_exceeded: 'deadline_exceeded'});

const countItems = value => Array.isArray(value) ? Math.min(value.length, 1_000_000) : 0;
const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

function projectJobReceipts(state) {
  const byId = new Map();
  const history = Array.isArray(state?.job_history) ? state.job_history : [];
  let incomplete = history.length > 32 || (state?.job_history !== undefined && !Array.isArray(state.job_history));
  const current = state?.job_state;
  const legacyLoop = !current && state?.loop_state ? {job_id: state.loop_state.job_id, state: LOOP_TO_JOB_STATE[state.loop_state.status]} : null;
  const candidates = [...history.slice(-32), current || legacyLoop].filter(Boolean);
  for (const item of candidates) {
    if (!item || typeof item !== 'object' || !JOB_ID.test(item.job_id) || !JOB_STATES.has(item.state)) { incomplete = true; continue; }
    const keyHash = item.idempotency?.key_sha256;
    if (item.idempotency !== undefined && (typeof keyHash !== 'string' || !/^[a-f0-9]{64}$/.test(keyHash))) incomplete = true;
    const resumedAs = item.resumed_as ?? item.superseded_by;
    if (resumedAs !== undefined && !JOB_ID.test(resumedAs)) incomplete = true;
    byId.set(item.job_id, {project_id: state?.project_id, mission_id: state?.mission_id, job_id: item.job_id, status: item.state,
      ...(typeof resumedAs === 'string' && JOB_ID.test(resumedAs) ? {resumed_as: resumedAs} : {}),
      ...(typeof keyHash === 'string' && /^[a-f0-9]{64}$/.test(keyHash) ? {idempotency_key_sha256: keyHash} : {})});
  }
  if (state?.loop_state && current && state.loop_state.job_id !== current.job_id) incomplete = true;
  return {receipts: [...byId.values()], truncated: incomplete};
}

/** Return the bounded, read-only mission_status view without exposing mission content. */
export function projectReadOnlyMissionStatus(state) {
  const updatedAt = typeof state?.updated_at === 'string' && UPDATED_AT.test(state.updated_at) &&
    Number.isFinite(Date.parse(state.updated_at)) && new Date(state.updated_at).toISOString() === state.updated_at ? state.updated_at : undefined;
  const projectedJobs = projectJobReceipts(state);
  return {state: state ? {
    project_id: state.project_id, mission_id: state.mission_id, status: state.status,
    goal: String(state.goal || '').slice(0, 2_000), next_action: String(state.next_action || '').slice(0, 2_000),
    ...(updatedAt ? {updated_at: updatedAt} : {}), sequence: state.sequence,
    usage: state.usage && typeof state.usage === 'object' ? {
      calls: nonNegativeInteger(state.usage.calls),
      failed_calls: nonNegativeInteger(state.usage.failed_calls),
      input_tokens: nonNegativeInteger(state.usage.input_tokens),
      output_tokens: nonNegativeInteger(state.usage.output_tokens),
      total_tokens: nonNegativeInteger(state.usage.total_tokens),
      cost_usd: Number.isFinite(state.usage.cost_usd) && state.usage.cost_usd >= 0 ? state.usage.cost_usd : null,
      unknown_cost_calls: nonNegativeInteger(state.usage.unknown_cost_calls),
    } : null,
    counts: {acceptance_criteria: countItems(state.acceptance_criteria), completed_tasks: countItems(state.completed_tasks),
      active_tasks: countItems(state.active_tasks), blocked_tasks: countItems(state.blocked_tasks)},
    job_receipts: projectedJobs.receipts, job_receipts_truncated: projectedJobs.truncated,
  } : null, recent_events: [], journal_integrity: {invalid_lines: 0, last_seq: 0}};
}
