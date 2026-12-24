import {ToolError} from './errors.js';
import {MAX_PROVIDER_DISPATCHES_PER_TASK, ROLES} from './constants.js';
import {TASK_TYPES} from './routing-stats.js';
import {assertMissionFence} from './mission-fencing.js';
import {assertMissionTaskTransition, TASK_TRANSITION_LIMIT, taskTransitionReason} from './mission-task-state.js';
import {assertOutputSchemaDefinition, delegateStructured, parseStructured, withOutputSchemaInstruction} from './tool-extensions.js';
import {settleStoppedDag} from './mission-cancellation.js';
import {validateAcpStagedChanges} from './acp-staged-proposal.js';
// Mission plans as a small DAG. Each node is one delegated task; nodes whose dependencies are done run in
// parallel, their dependency outputs are passed as untrusted data, and every transition is persisted in the
// mission's dag_state so a paused, cancelled or restarted job resumes without repeating finished nodes.
const NODE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const CLI_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_NODES = 30;
const OUTPUT_CHARS = 4000;
const CLI_PATCH_OUTPUT_CHARS = 64_000;
import {missionTaskComplexitySignals, planHash, fullPlanHash, nodePrompt, safeDagRetryDelay, safeDagRetryFailure, waitForDagRetry, validateAcpRouteEscalation, validateRouteAttemptEvents, createRouteAttemptRecorder, assertAcpRouteEscalation, validateCliReviewerDistinctCliId} from './mission-dag-support.js';
export {missionTaskComplexitySignals, planHash, fullPlanHash} from './mission-dag-support.js';
export const TASK_ATTEMPT_LIMIT = 10_000;
const DAG_TRANSITIONS = Object.freeze({
  pending: new Set(['pending', 'running', 'skipped']),
  running: new Set(['running', 'pending', 'retry_wait', 'done', 'failed', 'uncertain', 'dead_letter']),
  retry_wait: new Set(['retry_wait', 'pending', 'cancelled']),
  done: new Set(['done']),
  failed: new Set(['failed']),
  skipped: new Set(['skipped']),
  uncertain: new Set(['uncertain']),
  cancelled: new Set(['cancelled']),
});

export function assertDagTransition(from, to) {
  if (!DAG_TRANSITIONS[from]?.has(to)) {
    throw new ToolError('invalid_task_transition', 'Mission task state transition is not allowed', {from, to});
  }
}

function setDagStatus(entry, status, fields = {}) {
  assertDagTransition(entry.status, status);
  Object.assign(entry, fields, {status});
}

export function validatePlan(plan) {
  const nodes = plan?.nodes;
  if (!Array.isArray(nodes) || !nodes.length || nodes.length > MAX_NODES) throw new ToolError('invalid_plan', `plan.nodes must have 1-${MAX_NODES} nodes`);
  const ids = new Set();
  const normalized = nodes.map(node => {
    if (!NODE_ID.test(node?.id || '')) throw new ToolError('invalid_plan', 'every node needs an id of letters, digits, _ or -', {id: String(node?.id ?? '').slice(0, 64)});
    if (ids.has(node.id)) throw new ToolError('invalid_plan', 'node ids must be unique', {id: node.id});
    ids.add(node.id);
    if (typeof node.prompt !== 'string' || !node.prompt.trim()) throw new ToolError('invalid_plan', 'every node needs a prompt', {id: node.id});
    const role = node.role || 'worker';
    if (!ROLES.includes(role)) throw new ToolError('invalid_plan', 'unsupported role', {id: node.id, role});
    if (node.task_type !== undefined && !TASK_TYPES.includes(node.task_type)) throw new ToolError('invalid_plan', 'unsupported task_type', {id: node.id});
    if (node.executor !== undefined && node.executor !== 'delegate' && node.executor !== 'acp' && node.executor !== 'cli') throw new ToolError('invalid_plan', 'executor must be delegate, acp or cli', {id: node.id});
    if (node.executor === 'cli' && (!['reviewer', 'worker'].includes(role) || typeof node.cli_id !== 'string' || !CLI_ID.test(node.cli_id))) {
      throw new ToolError('invalid_plan', 'CLI executor requires a reviewer or worker role and a valid cli_id of at most 128 characters', {id: node.id});
    }
    if (node.executor !== 'cli' && node.cli_id !== undefined) throw new ToolError('invalid_plan', 'cli_id is only valid for CLI executor nodes', {id: node.id});
    if (node.output_schema !== undefined && (!node.output_schema || typeof node.output_schema !== 'object' || Array.isArray(node.output_schema))) {
      throw new ToolError('invalid_plan', 'output_schema must be an object', {id: node.id});
    }
    if (node.output_schema !== undefined) {
      if (node.executor === 'cli' && role === 'worker') throw new ToolError('invalid_plan', 'Structured output is not supported for CLI patch workers', {id: node.id});
      try { assertOutputSchemaDefinition(node.output_schema); }
      catch (error) { throw new ToolError('invalid_plan', `invalid output_schema for node ${node.id}`, {cause: error.message}); }
    }
    return {id: node.id, title: String(node.title || node.id).slice(0, 200), role, prompt: node.prompt, task_type: node.task_type,
      ...(node.executor === 'acp' ? {executor: 'acp'} : {}),
      ...(node.executor === 'cli' ? {executor: 'cli', cli_id: node.cli_id} : {}),
      ...(node.output_schema !== undefined ? {output_schema: node.output_schema} : {}),
      depends_on: [...new Set(node.depends_on || [])], max_attempts: Math.min(Math.max(Number(node.max_attempts) || 2, 1), 3)};
  });
  for (const node of normalized) {
    for (const dep of node.depends_on) if (dep === node.id || !ids.has(dep)) throw new ToolError('invalid_plan', 'depends_on must reference other existing nodes', {id: node.id, depends_on: dep});
  }
  // Kahn's algorithm: every node must become ready at some point.
  const indegree = new Map(normalized.map(n => [n.id, n.depends_on.length]));
  const queue = normalized.filter(n => !n.depends_on.length).map(n => n.id);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift();
    visited++;
    for (const n of normalized) if (n.depends_on.includes(id)) { indegree.set(n.id, indegree.get(n.id) - 1); if (!indegree.get(n.id)) queue.push(n.id); }
  }
  if (visited !== normalized.length) throw new ToolError('invalid_plan', 'plan has a dependency cycle');
  validateCliReviewerDistinctCliId(normalized);
  return normalized;
}

/**
 * Runs the plan of a job. Returns {status, failed_nodes?}. Throws ToolError('cancelled'|'deadline_exceeded') when stopped.
 * job: {id, project_id, mission_id, goal, plan (normalized nodes), dag (node states), pauseRequested, controller}
 */
export async function runDag(job, {router, memory, parallel = 3, stopError, acpExecutor, cliExecutor}) {
  const {nodes} = job;
  const state = job.dag;
  const signal = job.controller.signal;
  for (const node of nodes) {
    const entry = state[node.id];
    if (entry?.acp_route_escalation) {
      const routeEscalation = validateAcpRouteEscalation(entry.acp_route_escalation);
      if (routeEscalation.fallback_attempt_id !== `${entry.attempt_id}:fallback`) {
        throw new ToolError('acp_route_evidence_invalid', 'Persisted ACP fallback attempt ID does not match its parent DAG attempt');
      }
      assertAcpRouteEscalation(acpExecutor, job, node, entry, routeEscalation);
    }
  }
  let persistence = Promise.resolve();
  let checkpointVersion = job.taskCheckpointVersion ?? (job.previousTaskState?.plan_hash === job.plan_hash
    ? Math.max(0, Number(job.previousTaskState.checkpoint_version) || 0) : 0);
  const persist = () => {
    const patch = {dag_state: {job_id: job.id, plan_hash: job.plan_hash, updated_at: new Date().toISOString(), nodes: JSON.parse(JSON.stringify(state))}};
    const previous = job.previousTaskState?.plan_hash === job.plan_hash
      ? (job.previousTaskState.tasks || job.previousTaskState.nodes || {}) : {};
    const version = ++checkpointVersion;
    patch.task_state = {schema: 1, plan_hash: job.plan_hash, checkpoint_version: version,
      updated_at: new Date().toISOString(), tasks: Object.fromEntries(nodes.map(node => {
      const entry = state[node.id];
      const taskStatus = entry.status === 'done' ? 'succeeded' : entry.status === 'pending'
        ? (node.depends_on.every(id => state[id].status === 'done') ? 'ready' : 'blocked') : entry.status;
      return [node.id, {state: taskStatus, generation: entry.generation || previous[node.id]?.generation || 1,
        attempts: entry.attempts || 0, max_attempts: node.max_attempts, depends_on: [...node.depends_on], title: node.title,
        provider_dispatches: entry.provider_dispatches || 0, max_provider_dispatches: MAX_PROVIDER_DISPATCHES_PER_TASK,
        ...(entry.escalation_claimed ? {escalation_claimed: true} : {}),
        ...(entry.attempt_id ? {attempt_id: entry.attempt_id} : {}),
        ...(entry.attempt_status ? {attempt_status: entry.attempt_status} : {}),
        ...(entry.attempt_effect_outcome ? {attempt_effect_outcome: entry.attempt_effect_outcome} : {}),
        ...(entry.acp_route_escalation ? {acp_route_escalation: entry.acp_route_escalation} : {}),
        ...(entry.acp_route_escalation ? {acp_route_attempt_count: 2} : {}),
        ...(entry.route_attempt_events?.length ? {route_attempt_events: validateRouteAttemptEvents(entry.route_attempt_events,
          {expectedAttemptId: entry.route_attempt_binding_id}), route_attempt_binding_id: entry.route_attempt_binding_id} : {}),
        ...(entry.staged_changes !== undefined ? {staged_changes: entry.staged_changes} : {}),
        ...(entry.output !== undefined ? {output: entry.output} : {}), ...(entry.provider ? {provider: entry.provider} : {}),
        ...(entry.structured_output !== undefined ? {structured_output: entry.structured_output} : {}),
        ...(entry.model ? {model: entry.model} : {}), ...(entry.error ? {error: entry.error} : {}),
        ...(entry.next_attempt_at ? {next_attempt_at: entry.next_attempt_at} : {}),
        ...(entry.finished_at ? {finished_at: entry.finished_at} : {})}];
    }))};
    const write = () => memory.mutateMission(job.project_id, job.mission_id, current => {
      if (job.fence) assertMissionFence(current, job.fence);
      const persisted = current.task_state;
      if (job.plan_hash) {
        const priorPlanHash = persisted?.plan_hash ?? current.dag_state?.plan_hash;
        const priorTasks = [persisted?.tasks, persisted?.nodes, current.dag_state?.nodes].flatMap(tasks =>
          tasks && typeof tasks === 'object' && !Array.isArray(tasks) ? Object.values(tasks) : []);
        const unresolvedTask = priorTasks.some(task =>
          ['running', 'uncertain'].includes(task?.state || task?.status));
        const latestProviderEvents = new Map();
        for (const event of current.provider_attempt_events || []) latestProviderEvents.set(event.attempt_id, event);
        const unresolvedProviderCall = [...latestProviderEvents.values()].some(event =>
          event.schema === 2 && ['prepared', 'submitted', 'unknown'].includes(event.state));
        if (priorPlanHash !== job.plan_hash && (unresolvedTask || unresolvedProviderCall)) {
          throw new ToolError('mission_reconciliation_required',
            'An uncertain or in-flight task from a different plan must be reconciled before replacing its checkpoint');
        }
      }
      if (persisted?.plan_hash === job.plan_hash && (Number(persisted.checkpoint_version) || 0) > version) return current;
      const previousTasks = persisted?.plan_hash === job.plan_hash ? (persisted.tasks || {}) : {};
      const transitions = current.task_transitions || [];
      if (!Array.isArray(transitions)) throw new ToolError('memory_integrity', 'Persisted task transition history has an invalid shape');
      const newTransitions = [];
      const attempts = current.task_attempts || [];
      if (!Array.isArray(attempts)) throw new ToolError('memory_integrity', 'Persisted mission task attempt history has an invalid shape');
      const newAttempts = [];
      const occurredAt = patch.task_state.updated_at;
      let redriveAuthorized = false;
      const redriveAffected = new Set(job.redrive ? [job.redrive.task_id] : []);
      if (job.redrive) for (let changed = true; changed;) {
        changed = false;
        for (const node of nodes) if (!redriveAffected.has(node.id) && node.depends_on.some(id => redriveAffected.has(id))) {
          redriveAffected.add(node.id);
          changed = true;
        }
      }
      for (const node of nodes) {
        const fromState = previousTasks[node.id]?.state;
        const toState = patch.task_state.tasks[node.id].state;
        const redriveTarget = Boolean(job.redrive && node.id === job.redrive.task_id && fromState === (job.redrive.source_state || 'uncertain') && toState === 'running' &&
          patch.task_state.tasks[node.id].generation === job.redrive.next_generation &&
          patch.task_state.tasks[node.id].attempt_id !== job.redrive.task_attempt_id);
        const reopenedDependent = Boolean(job.redrive && node.id !== job.redrive.task_id && redriveAffected.has(node.id) &&
          fromState === 'skipped' && previousTasks[node.id]?.error === 'dependency_failed' && toState === 'blocked');
        if (redriveTarget || reopenedDependent) redriveAuthorized = true;
        else assertMissionTaskTransition(fromState, toState);
        if (fromState === toState) continue;
        if (transitions.length + newTransitions.length >= TASK_TRANSITION_LIMIT) {
          throw new ToolError('task_transition_history_full', 'Mission task transition history reached its fixed capacity; export or continue in a new mission', {max_transitions: TASK_TRANSITION_LIMIT});
        }
        newTransitions.push({schema: 1, transition_id: crypto.randomUUID(), job_id: job.id, plan_hash: job.plan_hash,
          task_id: node.id, generation: patch.task_state.tasks[node.id].generation, from_state: fromState ?? null,
          to_state: toState, actor: 'mission_dag', reason: redriveTarget ? 'operator_redrive' : reopenedDependent ? 'redrive_dependency_reopened' : taskTransitionReason(fromState, toState),
          ...(redriveTarget || reopenedDependent ? {redrive_action_id: job.redrive.action_id} : {}), occurred_at: occurredAt,
          checkpoint_version: version});
      }
      for (const node of nodes) {
        const before = previousTasks[node.id];
        const after = patch.task_state.tasks[node.id];
        if (!after.attempt_id || !after.attempt_status ||
            (before?.attempt_id === after.attempt_id && before?.attempt_status === after.attempt_status)) continue;
        if (attempts.length + newAttempts.length >= TASK_ATTEMPT_LIMIT) {
          throw new ToolError('task_attempt_history_full', 'Mission task attempt history reached its fixed capacity; export or continue in a new mission', {max_attempts: TASK_ATTEMPT_LIMIT});
        }
        newAttempts.push({schema: 1, event_id: crypto.randomUUID(), attempt_id: after.attempt_id,
          job_id: job.id, plan_hash: job.plan_hash, task_id: node.id,
          generation: after.generation, attempt: after.attempts, status: after.attempt_status,
          ...(after.attempt_effect_outcome ? {effect_outcome: after.attempt_effect_outcome} : {}),
          actor: 'mission_dag', reason: after.attempt_status, occurred_at: occurredAt,
          checkpoint_version: version});
      }
      const lifecycleInput = {...patch,
        task_transitions: [...transitions, ...newTransitions],
        task_attempts: [...attempts, ...newAttempts],
        ...(Object.hasOwn(current, 'provider_attempt_events') ? {provider_attempt_events: current.provider_attempt_events} : {})};
      const lifecyclePatch = job.persistLifecycle?.(current, lifecycleInput);
      if (job.redrive && current.job_state?.state === 'queued' && lifecyclePatch?.job_state?.state === 'running' && !redriveAuthorized) {
        throw new ToolError('mission_redrive_recovery_invalid', 'Redrive authorization did not reopen its task in the fenced dispatch checkpoint');
      }
      if (lifecyclePatch !== undefined && (!lifecyclePatch || typeof lifecyclePatch !== 'object' || Array.isArray(lifecyclePatch) ||
          Object.getPrototypeOf(lifecyclePatch) !== Object.prototype || typeof lifecyclePatch.then === 'function' ||
          ['dag_state', 'task_state', 'task_transitions', 'task_attempts', 'provider_attempt_events', 'sequence', 'updated_at'].some(key => Object.hasOwn(lifecyclePatch, key)))) {
        throw new ToolError('invalid_mission_lifecycle_patch', 'Mission lifecycle persistence callback must synchronously return additional mission fields');
      }
      return {...current, ...patch, ...(lifecyclePatch || {}),
        ...(transitions.length || newTransitions.length ? {task_transitions: lifecycleInput.task_transitions} : {}),
        ...(attempts.length || newAttempts.length ? {task_attempts: lifecycleInput.task_attempts} : {}),
        sequence: (current.sequence || 0) + 1, updated_at: occurredAt};
    });
    const pending = persistence.then(write);
    persistence = pending.catch(() => undefined);
    return pending;
  };
  const running = new Map();
  let resolveAborted;
  const aborted = new Promise(resolve => { resolveAborted = resolve; });
  if (signal.aborted) resolveAborted();
  else signal.addEventListener('abort', resolveAborted, {once: true});
  let drainedRetrySnapshot = '';
  const start = node => {
    const entry = state[node.id];
    const attempt = entry.attempts;
    const work = (async () => {
      try {
        const taskPrompt = () => {
          const prompt = nodePrompt(job.goal, node, nodes, state);
          return node.output_schema === undefined ? prompt : withOutputSchemaInstruction({prompt}, node.output_schema).prompt;
        };
        if (node.executor === 'acp') {
          if (typeof acpExecutor !== 'function') throw new ToolError('acp_executor_unavailable', 'This mission node requires an injected ACP executor');
          const result = await acpExecutor({
            task: {id: node.id, title: node.title, role: node.role, task_type: node.task_type,
              prompt: taskPrompt(), attempt: entry.attempts, attempt_id: entry.attempt_id,
              generation: entry.generation, plan_hash: fullPlanHash(nodes),
              recordRouteAttempt: createRouteAttemptRecorder(entry, persist),
              ...(node.executor === 'acp' && node.role === 'reviewer'
                ? {review_changes: validateAcpStagedChanges(node.depends_on.flatMap(id => state[id].staged_changes || []))} : {})},
            // The trusted ACP composition binds runtime profiles to the complete, validated DAG.
            // Pass the manager-owned normalized nodes; never reconstruct this mapping from caller data.
            job: {id: job.id, project_id: job.project_id, mission_id: job.mission_id, nodes},
            signal,
          });
          if (!result || result.status !== 'completed' || typeof result.content !== 'string') throw new ToolError('provider_effect_unknown', 'ACP task outcome is unknown or unrecognized');
          const stagedChanges = result.staged_changes === undefined ? undefined : validateAcpStagedChanges(result.staged_changes);
          const routeEscalation = validateAcpRouteEscalation(result.route_escalation);
          if (routeEscalation && routeEscalation.fallback_attempt_id !== `${entry.attempt_id}:fallback`) {
            throw new ToolError('acp_route_evidence_invalid', 'ACP fallback attempt ID does not match its parent DAG attempt');
          }
          if (routeEscalation) assertAcpRouteEscalation(acpExecutor, job, node, entry, routeEscalation);
          if (node.role === 'reviewer' && stagedChanges?.length) {
            throw new ToolError('acp_capability_denied', 'Read-only ACP reviewer returned staged file changes');
          }
          let structured = {};
          if (node.output_schema !== undefined) {
            try { structured = {structured_output: parseStructured(result.content, node.output_schema)}; }
            catch (error) {
              // A worker may already have staged changes. Require reconciliation.
              if (stagedChanges?.length) throw new ToolError('provider_effect_unknown', 'ACP output invalid after staged changes');
              throw error;
            }
          }
          if (signal.aborted || entry.status !== 'running' || entry.attempts !== attempt) return;
          entry.attempt_status = 'returned';
          setDagStatus(entry, 'done', {provider: String(result.provider || 'acp').slice(0, 100),
            ...(result.model ? {model: String(result.model).slice(0, 100)} : {}),
            ...(node.role !== 'reviewer' && stagedChanges !== undefined ? {staged_changes: stagedChanges} : {}),
            ...(routeEscalation ? {acp_route_escalation: routeEscalation} : {}), ...structured,
            output: result.content.slice(0, OUTPUT_CHARS), finished_at: new Date().toISOString()});
          delete entry.error;
          await persist();
          return;
        }
        if (node.executor === 'cli') {
          if (typeof cliExecutor !== 'function') throw new ToolError('cli_executor_unavailable', 'This mission node requires an injected trusted CLI executor');
          const result = await cliExecutor({
            task: {id: node.id, title: node.title, role: node.role, task_type: node.task_type,
              prompt: taskPrompt(), cli_id: node.cli_id, attempt: entry.attempts,
              attempt_id: entry.attempt_id, generation: entry.generation, plan_hash: fullPlanHash(nodes)},
            job: {id: job.id, project_id: job.project_id, mission_id: job.mission_id, nodes}, signal,
          });
          if (!result || result.status !== 'completed' || typeof result.content !== 'string') {
            throw new ToolError('cli_effect_unknown', 'CLI reviewer outcome is unknown or unrecognized');
          }
          const structured = node.output_schema === undefined ? {} : {structured_output: parseStructured(result.content, node.output_schema)};
          if (signal.aborted || entry.status !== 'running' || entry.attempts !== attempt) return;
          if (node.role === 'worker' && result.content.length > CLI_PATCH_OUTPUT_CHARS) throw new ToolError('cli_output_too_large', 'CLI patch proposal exceeded its persisted output limit');
          entry.attempt_status = 'returned';
          setDagStatus(entry, 'done', {provider: 'cli', model: node.cli_id, ...structured,
            output: result.content.slice(0, node.role === 'worker' ? CLI_PATCH_OUTPUT_CHARS : OUTPUT_CHARS), finished_at: new Date().toISOString()});
          delete entry.error;
          await persist();
          return;
        }
        const call = async value => router.delegate({...value, project_id: job.project_id, mission_id: job.mission_id, role: node.role, task_type: node.task_type,
          // Keep the stable DAG task identity for recovery/ledger correlation; make each schema repair a distinct request.
          request_id: value.task_id?.startsWith('structured-attempt-') ? `${job.id}:${node.id}:${value.task_id}` : job.id,
          task_id: node.id, task_attempt_id: entry.attempt_id, task_generation: entry.generation, plan_hash: fullPlanHash(nodes), signal, fence: job.fence,
          ...(node.role === 'reviewer' ? {independent: true, forbiddenTargets: node.depends_on.flatMap(id => {
            const completed = state[id];
            return typeof completed.provider === 'string' && typeof completed.model === 'string'
              ? [`${completed.provider}:${completed.model}`] : [];
          })} : {}),
          complexity_signals: missionTaskComplexitySignals(node, attempt, job.goal),
          claimEscalation: async () => {
            if (entry.escalation_claimed) return false;
            entry.escalation_claimed = true;
            await persist();
            return true;
          },
          claimProviderDispatch: async () => {
            const used = Number.isSafeInteger(entry.provider_dispatches) && entry.provider_dispatches >= 0 ? entry.provider_dispatches : MAX_PROVIDER_DISPATCHES_PER_TASK;
            if (used >= MAX_PROVIDER_DISPATCHES_PER_TASK) return false;
            entry.provider_dispatches = used + 1;
            await persist();
            return true;
          }, disableProviderRetries: true});
        const out = await delegateStructured({input: {project_id: job.project_id, mission_id: job.mission_id, role: node.role, task_type: node.task_type,
          request_id: job.id, task_id: node.id, task_attempt_id: entry.attempt_id, task_generation: entry.generation, plan_hash: fullPlanHash(nodes), signal,
          fence: job.fence, prompt: nodePrompt(job.goal, node, nodes, state)}, outputSchema: node.output_schema,
          maxProviderDispatches: MAX_PROVIDER_DISPATCHES_PER_TASK, escalationTarget: router.cfg?.escalationTarget,
          retryInstruction: '\n\nReturn ONLY JSON matching the requested output schema, without markdown or commentary.', call});
        if (signal.aborted || entry.status !== 'running' || entry.attempts !== attempt) return;
        entry.attempt_status = 'returned';
        setDagStatus(entry, 'done', {provider: out.provider, model: out.model, output: String(out.content).slice(0, OUTPUT_CHARS),
          ...(out.structured_output !== undefined ? {structured_output: out.structured_output} : {}), finished_at: new Date().toISOString()});
        delete entry.error;
      } catch (error) {
        if (signal.aborted) {
          if (entry.status === 'running' && entry.attempts === attempt) {
            entry.attempt_status = 'outcome_unknown';
            setDagStatus(entry, 'uncertain', {error: node.executor === 'acp' && error?.code === 'acp_cleanup_unconfirmed'
              ? 'acp_cleanup_unconfirmed' : 'effect_outcome_unknown', finished_at: new Date().toISOString()});
          }
          throw stopError(signal);
        }
        if (entry.status !== 'running' || entry.attempts !== attempt) return;
        if (error instanceof ToolError && error.code === 'provider_effect_unknown') {
          entry.attempt_status = 'outcome_unknown';
          entry.error = 'effect_outcome_unknown';
          setDagStatus(entry, 'uncertain', {error: 'effect_outcome_unknown', finished_at: new Date().toISOString()});
          await persist();
          return;
        }
        entry.attempt_status = 'error_returned';
        entry.error = error instanceof ToolError ? error.code : 'internal_error';
        const retryableFailure = safeDagRetryFailure(error);
        const retryDelay = entry.attempts < node.max_attempts ? safeDagRetryDelay(error, entry.attempts, router) : null;
        if (retryDelay !== null) {
          entry.attempt_effect_outcome = 'failed_before_effect';
          setDagStatus(entry, 'retry_wait', {next_attempt_at: new Date(Date.now() + retryDelay).toISOString()});
        } else if (entry.attempts >= node.max_attempts && retryableFailure) {
          entry.attempt_effect_outcome = 'failed_before_effect';
          setDagStatus(entry, 'dead_letter', {finished_at: new Date().toISOString()});
        } else {
          setDagStatus(entry, 'failed', {finished_at: new Date().toISOString()});
        }
      }
      if (entry.attempts === attempt && entry.status !== 'uncertain' && !(signal.aborted && entry.status !== 'done')) await persist();
    })();
    const settled = work.finally(() => running.delete(node.id));
    settled.catch(() => undefined);
    running.set(node.id, settled);
  };
  let stopped = null;
  for (;;) {
    if (signal.aborted && !stopped) stopped = stopError(signal);
    if (!stopped && !job.pauseRequested) {
      let promoted = false;
      for (const node of nodes) {
        const entry = state[node.id];
        if (entry.status !== 'retry_wait' || Date.parse(entry.next_attempt_at) > Date.now()) continue;
        setDagStatus(entry, 'pending');
        delete entry.next_attempt_at;
        promoted = true;
      }
      if (promoted) {
        drainedRetrySnapshot = '';
        await persist();
      }
    }
    if (stopped && running.size) {
      await settleStoppedDag({nodes, state, running, persist, setStatus: setDagStatus});
      break;
    }
    for (const node of nodes) {
      const entry = state[node.id];
      if (entry.status === 'pending' && node.depends_on.some(id => ['failed', 'skipped', 'dead_letter'].includes(state[id].status))) {
        setDagStatus(entry, 'skipped', {error: 'dependency_failed'});
      }
    }
    if (!stopped && !job.pauseRequested) {
      const redriveTargetPending = job.redrive && state[job.redrive.task_id]?.status !== 'done';
      const ready = nodes.filter(n => state[n.id].status === 'pending' && n.depends_on.every(id => state[id].status === 'done') &&
        (!redriveTargetPending || n.id === job.redrive.task_id));
      const admitted = ready.slice(0, Math.max(0, parallel - running.size));
      for (const node of admitted) {
        delete state[node.id].attempt_effect_outcome;
        delete state[node.id].staged_changes;
        setDagStatus(state[node.id], 'running', {attempts: (state[node.id].attempts || 0) + 1,
          attempt_id: crypto.randomUUID(), attempt_status: 'started', started_at: new Date().toISOString()});
      }
      if (admitted.length) {
        await persist();
        if (signal.aborted || job.pauseRequested) {
          for (const node of admitted) setDagStatus(state[node.id], 'pending');
          await persist();
          if (signal.aborted) throw stopError(signal);
        } else for (const node of admitted) start(node);
      }
    }
    const waiting = nodes.filter(node => state[node.id].status === 'retry_wait');
    if (stopped && waiting.length) {
      for (const node of waiting) setDagStatus(state[node.id], 'cancelled', {finished_at: new Date().toISOString()});
      await persist();
    }
    if (!running.size && !stopped && !job.pauseRequested && waiting.length) {
      const retrySnapshot = JSON.stringify(waiting.map(node => [node.id, state[node.id].attempt_id, state[node.id].next_attempt_at]).sort(([a], [b]) => a.localeCompare(b)));
      if (retrySnapshot !== drainedRetrySnapshot) {
        await persist();
        drainedRetrySnapshot = retrySnapshot;
      }
      const nextAt = Math.min(...waiting.map(node => Date.parse(state[node.id].next_attempt_at)));
      await waitForDagRetry(signal, Math.min(250, Math.max(1, nextAt - Date.now())));
      continue;
    }
    if (!running.size) break;
    try {
      const outcome = await Promise.race([...running.values(), aborted.then(() => ({aborted: true}))]);
      if (outcome?.aborted) stopped = stopError(signal);
    } catch (error) { stopped = stopped || error; }
  }
  await Promise.allSettled([...running.values()]);
  await persist();
  if (stopped) throw stopped;
  if (job.pauseRequested && nodes.some(n => ['pending', 'retry_wait'].includes(state[n.id].status))) return {status: 'paused'};
  const failed = nodes.filter(n => ['failed', 'skipped', 'uncertain', 'dead_letter', 'cancelled'].includes(state[n.id].status))
    .map(n => ({id: n.id, status: state[n.id].status, error: state[n.id].error}));
  return failed.length ? {status: 'failed', failed_nodes: failed} : {status: 'nodes_completed'};
}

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

export function dagSummary(state) {
  const nodes = Object.values(state || {});
  const count = status => nodes.filter(n => n.status === status).length;
  return {nodes: nodes.length, done: count('done'), running: count('running'), pending: count('pending'), failed: count('failed'),
    ...(count('dead_letter') ? {dead_letter: count('dead_letter')} : {}), skipped: count('skipped'),
    ...(count('uncertain') ? {uncertain: count('uncertain')} : {})};
}
