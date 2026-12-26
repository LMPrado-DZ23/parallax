import crypto from 'node:crypto';
import {ToolError, safeText, throwIfAborted} from './errors.js';
import {assertMissionFence} from './mission-fencing.js';
import {MAX_PROVIDER_DISPATCHES_PER_TASK, NO_FAILOVER_KINDS, ROLES} from './constants.js';
import {buildMessages} from './prompts.js';
import {taskTypeOf} from './routing-stats.js';
import {targetKey} from './targets.js';
import {classifyComplexity, estimateRoutingInputTokens, selectLeastCostCandidate} from './routing-complexity.js';

const TASK_ATTEMPT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const hashTaskPart = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 24);
const logicalTaskId = (requestId, taskId) => {
  const run = typeof requestId === 'string' || typeof requestId === 'number' ? hashTaskPart(requestId) : crypto.randomUUID();
  return `run-${run}-${hashTaskPart(taskId ?? 'delegate')}`;
};
const allowedRoles = new Set(ROLES);
function declaredCapability(cfg, target, taskType) {
  const key = targetKey(target);
  const value = cfg.escalationCapabilities?.[key]?.[taskType];
  return Number.isInteger(value) ? value : null;
}
function compareEscalationCapability(cfg, baseline, escalation, taskType) {
  const baselineRank = declaredCapability(cfg, baseline, taskType);
  const escalationRank = declaredCapability(cfg, escalation, taskType);
  if (baselineRank === null || escalationRank === null) return {ok: false, reason: baselineRank === null ? 'baseline_capability_missing' : 'escalation_capability_missing', baseline_rank: baselineRank, escalation_rank: escalationRank};
  if (escalationRank === baselineRank) return {ok: false, reason: 'capability_equal', baseline_rank: baselineRank, escalation_rank: escalationRank};
  if (escalationRank < baselineRank) return {ok: false, reason: 'capability_lower', baseline_rank: baselineRank, escalation_rank: escalationRank};
  return {ok: true, baseline_rank: baselineRank, escalation_rank: escalationRank};
}
function summarizeRoutingExclusions(exclusions) {
  const counts = new Map();
  for (const exclusion of exclusions) {
    for (const reason of exclusion.reasons || []) counts.set(reason, (counts.get(reason) || 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).slice(0, 16));
}
function assertRole(role) {
  if (!allowedRoles.has(role)) throw new ToolError('invalid_request', `Unsupported role: ${safeText(role, 40)}`);
  return role;
}

export async function delegate(router, {project_id = 'default', mission_id = crypto.randomUUID(), goal, prompt, role = 'worker', target = 'auto', metadata = {}, request_id, task_id,
    task_attempt_id, task_generation, plan_hash, independent = false, signal, task_type, fence, claimEscalation, claimProviderDispatch, disableProviderRetries = false,
    forceEscalation = false, escalationTrigger, escalationBaselines, suppressTaskTypeEscalationAudit = false, forbiddenTargets = [], strictTarget = false, complexity_signals, complexitySignals = complexity_signals} = {}) {
    if (!goal && !prompt) throw new ToolError('invalid_request', 'goal or prompt is required');
    const correlationValues = [task_attempt_id, task_generation, plan_hash];
    if (correlationValues.some(value => value !== undefined) &&
        (!TASK_ATTEMPT_UUID.test(task_attempt_id || '') || !Number.isSafeInteger(task_generation) || task_generation < 1 ||
          !SHA256.test(plan_hash || '') || typeof task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(task_id))) {
      throw new ToolError('invalid_request', 'DAG task correlation must contain a UUID, positive safe generation, full plan hash, and valid DAG task id');
    }
    assertRole(role);
    if (!Array.isArray(forbiddenTargets) || forbiddenTargets.length > 30 || forbiddenTargets.some(value => {
      if (typeof value !== 'string' || value.length > 240 || /[\0-\x20\x7f]/.test(value)) return true;
      const separator = value.indexOf(':');
      return separator < 1 || separator === value.length - 1;
    })) {
      throw new ToolError('invalid_request', 'forbiddenTargets must be a bounded list of provider:model keys');
    }
    throwIfAborted(signal);
    const logical_task_id = logicalTaskId(request_id, task_id);
    let localProviderDispatches = 0;
    const claimDispatch = async details => {
      if (localProviderDispatches >= MAX_PROVIDER_DISPATCHES_PER_TASK) return false;
      // Consume locally before awaiting the shared reservation, including concurrent claims.
      localProviderDispatches++;
      return claimProviderDispatch ? await claimProviderDispatch(details) : true;
    };
    const preferred = router.resolvePreferred(target);
    const log = router.logger.child({request_id, project_id, mission_id, role});
    await router.ensureMission(project_id, mission_id, goal || ''); // explicit goal only; prompts never overwrite harness fields
    if (fence) assertMissionFence(await router.memory.getMission(project_id, mission_id), fence);
    await router.memory.assertHeadroom(project_id, mission_id); // a full mission fails before any billable call
    await router.memory.appendEvent(project_id, mission_id, 'delegation_started', {role, target, metadata, request_id}, {fence});
    await router.refreshSharedCooldowns();
    const taskType = taskTypeOf(role, task_type);
    const forbidden = new Set(forbiddenTargets);
    const availableCandidates = strictTarget ? [...preferred] :
      [...preferred, ...router.availableTargets(taskType).filter(t => !preferred.some(p => targetKey(p) === targetKey(t)))];
    let candidates = availableCandidates.filter(candidate => !forbidden.has(targetKey(candidate)));
    const excludedIndependentTargets = availableCandidates.length - candidates.length;
    if (independent && forbiddenTargets.length) {
      try {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_independent_targets_excluded', {
          role, task_type: taskType, forbidden_target_count: forbiddenTargets.length,
          matched_target_count: excludedIndependentTargets,
        }, {fence});
      } catch {
        throw new ToolError('routing_audit_failed', 'Independent review target exclusions could not be confirmed in the audit journal; no provider was dispatched');
      }
    }
    // Independent reviewers must use the same restricted context for routing and dispatch.
    const contextOptions = independent ? {exclude: ['acceptance_criteria', 'decisions', 'invariants', 'tasks', 'files_and_tests',
      'known_failures', 'checkpoint', 'recent_events', 'recent_outputs']} : {};
    let context;
    let complexityRoute = null;
    if (target === 'auto' && router.cfg.adaptiveRouting !== false && (router.cfg.policy || 'free-first') === 'free-first' && Object.keys(router.cfg.inferenceCapabilities || {}).length) {
      const complexity = classifyComplexity(complexitySignals);
      context = await router.contextFor(project_id, mission_id, contextOptions);
      // Include role instructions and mission context in the cost ceiling. Reserve
      // the slightly longer failover message for every candidate.
      const routingMessages = buildMessages(role, context, prompt || goal, {previousTargetFailed: true});
      const inputTokens = estimateRoutingInputTokens(routingMessages.map(message => message.content).join('\n'));
      const routed = candidates.map(candidate => {
        const complexityLevels = router.cfg.inferenceCapabilities?.[targetKey(candidate)]?.[taskType];
        const cost = router.budget.estimateCost(candidate, inputTokens, router.cfg.maxOutputTokens || 4096);
        const local = candidate.location === 'local';
        const verified = router.verificationOf(candidate.name, candidate.model)?.inference_verified === true;
        const costSource = router.budget.costSource(candidate, cost);
        return {id: targetKey(candidate), kind: 'inference', capabilities: complexityLevels ? [taskType] : [], complexityLevels: complexityLevels || [], protocols: ['inference'],
          authenticated: local || verified, authorized: true, available: true, costUsdPerDispatch: cost,
          costSource: cost === null ? 'unknown' : costSource === 'configured_price' ? 'provider_price_table' : costSource === 'local' ? 'local_execution' : costSource, _target: candidate};
      });
      const selected = selectLeastCostCandidate({request: {kind: 'inference', capability: taskType, complexityLevel: complexity.level,
        protocol: 'inference', maxCostUsdPerDispatch: router.cfg.budget?.callCostUsd ?? 0}, candidates: routed});
      complexityRoute = {complexity, selected: selected.selected?.id || null, exclusions: selected.exclusions};
      if (!selected.selected) {
        try {
          await router.memory.appendEvent(project_id, mission_id, 'delegation_route_unavailable', {
            mode: 'complexity_aware', task_type: taskType, complexity_level: complexity.level,
            complexity_score: complexity.score, complexity_signals: complexity.signals,
            complexity_unknown_signals: complexity.unknownSignals,
            complexity_risk_signals: complexity.highRiskSignals,
            complexity_unknown_risk_signals: complexity.unknownRiskSignals,
            complexity_risk_signals_truncated: complexity.riskSignalsTruncated,
            eligible_targets: 0, excluded_targets: selected.exclusions.length,
            exclusion_reason_counts: summarizeRoutingExclusions(selected.exclusions),
          }, {fence});
        } catch {
          throw new ToolError('routing_audit_failed', 'No inference route was eligible and its decision could not be confirmed in the audit journal; no provider was dispatched');
        }
        throw new ToolError('no_providers', 'No eligible inference route satisfies configured capability, verification, and cost requirements', {routing: complexityRoute});
      }
      candidates = selected.eligible.map(item => item._target);
      await router.memory.appendEvent(project_id, mission_id, 'delegation_route_selected', {
        mode: 'complexity_aware', task_type: taskType, complexity_level: complexity.level,
        complexity_score: complexity.score, complexity_signals: complexity.signals,
        complexity_unknown_signals: complexity.unknownSignals,
        complexity_risk_signals: complexity.highRiskSignals,
        complexity_unknown_risk_signals: complexity.unknownRiskSignals,
        complexity_risk_signals_truncated: complexity.riskSignalsTruncated,
        target: selected.selected.id, cost_usd_per_dispatch: selected.selected.costUsdPerDispatch,
        cost_source: selected.selected.costSource, eligible_targets: selected.eligible.length,
        excluded_targets: selected.exclusions.length
      }, {fence});
    }
    const escalationTarget = (!complexityRoute || forceEscalation) && router.cfg.escalationTarget
      ? candidates.find(candidate => targetKey(candidate) === router.cfg.escalationTarget)
      : null;
    const baselineTarget = forceEscalation
      ? candidates.find(candidate => targetKey(candidate) === escalationBaselines?.[0]) || null
      : candidates.find(candidate => targetKey(candidate) !== router.cfg.escalationTarget) || null;
    let escalationCapability = escalationTarget && baselineTarget
      ? compareEscalationCapability(router.cfg, baselineTarget, escalationTarget, taskType)
      : {ok: false, reason: baselineTarget ? 'escalation_target_unavailable' : 'baseline_candidate_missing', baseline_rank: null, escalation_rank: null};
    if (forceEscalation && escalationCapability.ok) {
      if (!Array.isArray(escalationBaselines) || escalationBaselines.length !== 2) {
        escalationCapability = {ok: false, reason: 'baseline_candidate_missing'};
      } else for (const key of escalationBaselines) {
        const baseline = candidates.find(candidate => targetKey(candidate) === key);
        const comparison = baseline ? compareEscalationCapability(router.cfg, baseline, escalationTarget, taskType)
          : {ok: false, reason: 'baseline_candidate_missing'};
        if (!comparison.ok) { escalationCapability = comparison; break; }
      }
    }
    if (forceEscalation && !escalationTarget) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_unavailable', {
        task_type: taskType, target: router.cfg.escalationTarget, trigger: escalationTrigger || 'unspecified'
      }, {fence});
      throw new ToolError('escalation_target_unavailable', 'The operator-selected escalation target is not currently eligible for this task type');
    }
    const requiresEscalationTarget = !complexityRoute && target === 'auto' && Boolean(router.cfg.escalationTarget) && router.cfg.escalationTaskTypes?.includes(taskType);
    // A confirmed pre-effect inference failure can justify one immediate
    // capability escalation. Unknown outcomes remain fail-closed above; this
    // path is admitted only for an operator-declared strictly stronger target.
    const automaticFailureEscalation = target === 'auto' && Boolean(escalationTarget) &&
      escalationCapability.ok && !requiresEscalationTarget && !forceEscalation;
    if (escalationTarget && (forceEscalation || requiresEscalationTarget) && !escalationCapability.ok) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_rejected', {
        target: targetKey(escalationTarget), baseline_target: baselineTarget ? targetKey(baselineTarget) : null,
        task_type: taskType, trigger: escalationTrigger || (forceEscalation ? 'forced_escalation' : 'operator_task_type_policy'),
        reason: escalationCapability.reason, baseline_rank: escalationCapability.baseline_rank,
        escalation_rank: escalationCapability.escalation_rank, capability_source: 'operator_declared'
      }, {fence});
      throw new ToolError('escalation_capability_insufficient', 'Configured escalation target lacks a declared capability strictly higher than the default candidate', escalationCapability);
    }
    if (requiresEscalationTarget && !escalationTarget) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_unavailable', {
        task_type: taskType, target: router.cfg.escalationTarget
      }, {fence});
      throw new ToolError('escalation_target_unavailable', 'The operator-selected escalation target is not currently eligible for this task type');
    }
    const prioritizeEscalation = forceEscalation || (requiresEscalationTarget && Boolean(escalationTarget));
    const escalationWasExplicitlySelected = !forceEscalation && Boolean(escalationTarget && target !== 'auto' && preferred.some(candidate => targetKey(candidate) === router.cfg.escalationTarget));
    const escalationIsSoleCandidate = Boolean(escalationTarget && candidates.length === 1);
    if (escalationTarget) {
      for (let i = candidates.length - 1; i >= 0; i--) if (targetKey(candidates[i]) === router.cfg.escalationTarget) candidates.splice(i, 1);
      if (prioritizeEscalation || escalationWasExplicitlySelected) candidates.unshift(escalationTarget);
      else if (automaticFailureEscalation) candidates.push(escalationTarget);
      else if (!candidates.length) candidates.push(escalationTarget);
    }
    if (!candidates.length) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'no_providers', request_id}, {fence});
      throw new ToolError('no_providers', 'No eligible providers are configured or all are cooling down', {cooldowns: router.cooldowns()});
    }
    router.metrics?.increment('delegations_total', {role});
    const assignment = prompt || goal;
    const attempts = [];
    const denials = [];
    const attemptedTargets = new Set();
    let escalationAttempted = false;
    let adaptiveFallback = null;
    let adaptiveEscalationClaimed = false;
    context ??= await router.contextFor(project_id, mission_id, contextOptions);
    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index];
      throwIfAborted(signal);
      const isAdaptiveFallback = candidate === adaptiveFallback;
      const hasStrongerAdaptiveRoute = Boolean(complexityRoute && candidates.slice(index + 1).some(item =>
        Math.max(0, ...(router.cfg.inferenceCapabilities?.[targetKey(item)]?.[taskType] || [])) >
        Math.max(0, ...(router.cfg.inferenceCapabilities?.[targetKey(candidate)]?.[taskType] || []))));
      const isEscalationTarget = isAdaptiveFallback || (candidate === escalationTarget && !escalationWasExplicitlySelected && (prioritizeEscalation || !escalationIsSoleCandidate));
      if (isEscalationTarget) escalationAttempted = true;
      attemptedTargets.add(targetKey(candidate));
      if (index > 0 && attempts.length) {
        router.metrics?.increment('failovers_total');
        log.info('provider_failover', {provider: candidate.name, model: candidate.model, candidate_index: index});
      }
      const messages = buildMessages(role, context, assignment, {previousTargetFailed: attempts.length > 0});
      const outcome = await router.attemptTarget(candidate, messages, {project_id, mission_id, role, request_id, task_id: logical_task_id,
        ...(task_attempt_id ? {task_attempt_id, task_generation, plan_hash, dag_task_id: task_id} : {}),
        log, signal, task_type: taskType, fence, disableRetries: disableProviderRetries || isEscalationTarget, claimProviderDispatch: claimDispatch,
        ...(isEscalationTarget ? {beforeProviderDispatch: async () => {
          if (isAdaptiveFallback) {
            if (adaptiveEscalationClaimed || (claimEscalation && !(await claimEscalation({target: targetKey(candidate), task_type: taskType})))) {
              throw new ToolError('escalation_already_claimed', 'The one-use escalation has already been claimed');
            }
            adaptiveEscalationClaimed = true;
            await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_started', {
              target: targetKey(candidate), task_type: taskType, trigger: 'confirmed_pre_effect_failure',
              capability_source: 'operator_declared_complexity_levels'
            }, {fence});
            return;
          }
          if (suppressTaskTypeEscalationAudit && prioritizeEscalation && !forceEscalation) return;
          if (claimEscalation && !(await claimEscalation({target: router.cfg.escalationTarget, task_type: taskType}))) {
            throw new ToolError('escalation_already_claimed', 'The one-use escalation has already been claimed');
          }
          await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_started', {
            target: targetKey(candidate), task_type: taskType,
            trigger: escalationTrigger || (prioritizeEscalation ? 'operator_task_type_policy'
              : automaticFailureEscalation ? 'first_confirmed_pre_effect_failure' : 'first_provider_failure'), automatic: true,
            dispatch_stage: 'claim_admitted_pre_provider_call',
            baseline_target: baselineTarget ? targetKey(baselineTarget) : null,
            baseline_rank: escalationCapability.baseline_rank, escalation_rank: escalationCapability.escalation_rank,
            capability_source: 'operator_declared'
          }, {fence});
        }} : {}),
        ...(hasStrongerAdaptiveRoute ? {maxRetriesOverride: 0} : escalationTarget && !isEscalationTarget
          ? {maxRetriesOverride: Math.min(router.retry.maxRetries, automaticFailureEscalation && !escalationAttempted ? 0 : 1)}
          : {})});
      attempts.push(...outcome.attempts);
      if (outcome.denied) {
        denials.push(outcome.denied);
        router.metrics?.increment('budget_denials_total', {reason: outcome.denied.reason});
        if (complexityRoute) {
          // A denied adaptive dispatch ends this selection. Do not silently
          // spend on another route after the budget policy refused admission.
          await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'budget_exceeded', request_id}, {fence});
          throw new ToolError('budget_exceeded', 'Adaptive route denied by budget policy; no further targets were dispatched', {denials});
        }
        continue;
      }
      if (outcome.ok) return router.completeDelegation({project_id, mission_id, role, candidate, outcome, attempts, denials, request_id, log, fence});
      if (outcome.error.code === 'provider_effect_unknown') {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'provider_effect_unknown', request_id}, {fence});
        throw outcome.error;
      }
      await router.markFailure(candidate, outcome.error);
      if (NO_FAILOVER_KINDS.has(outcome.error.kind)) {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: outcome.error.kind, request_id}, {fence});
        throw new ToolError('invalid_request', 'Provider rejected the request as invalid; it was not sent to other providers', {attempts});
      }
      if (isEscalationTarget) {
        await router.memory.appendEvent(project_id, mission_id, 'delegation_escalation_failed', {
          target: targetKey(candidate), task_type: taskType, reason: outcome.error.kind
        }, {fence});
        break;
      }
      if (complexityRoute && !forceEscalation) {
        // Only a proven pre-effect failure can trigger one stronger eligible
        // route. All candidates already passed capability, cost and identity checks.
        const levels = router.cfg.inferenceCapabilities?.[targetKey(candidate)]?.[taskType] || [];
        const ceiling = levels.length ? Math.max(...levels) : 4;
        const next = outcome.error.effectOutcome === 'failed_before_effect'
          ? candidates.slice(index + 1).find(item => Math.max(0, ...(router.cfg.inferenceCapabilities?.[targetKey(item)]?.[taskType] || [])) > ceiling)
          : undefined;
        if (!next) break;
        adaptiveFallback = next;
        candidates.splice(index + 1, candidates.length - index - 1, next);
      }
      if (automaticFailureEscalation && !escalationAttempted && outcome.error.effectOutcome === 'failed_before_effect') {
        // Move the stronger route directly after the first confirmed no-effect
        // failure. The durable one-use claim, per-dispatch budget admission and
        // three-dispatch task cap still gate the actual call.
        const queuedIndex = candidates.indexOf(escalationTarget, index + 1);
        if (queuedIndex >= 0) candidates.splice(queuedIndex, 1);
        candidates.splice(index + 1, 0, escalationTarget);
      }
      context = await router.contextFor(project_id, mission_id, contextOptions);
    }
    if (!attempts.length && denials.length) {
      await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason: 'budget_exceeded', request_id}, {fence});
      throw new ToolError('budget_exceeded', 'No eligible target fits the configured budget or cost policy', {limit: 'target_policy', denials});
    }
    // Every target said the input is too large: tell the caller to shrink it instead of reporting generic outages.
    const reason = attempts.length && attempts.every(item => item.kind === 'context_length_exceeded') ? 'context_too_large' : 'all_providers_failed';
    await router.memory.appendEvent(project_id, mission_id, 'delegation_failed', {reason, failed_attempts: attempts.length, request_id}, {fence});
    if (reason === 'context_too_large') {
      throw new ToolError('context_too_large', 'Every eligible target rejected the input as too large; shorten the prompt or start a new mission with less context', {attempts});
    }
    throw new ToolError('all_providers_failed', 'All eligible providers failed', {attempts, ...(denials.length ? {budget_denials: denials} : {})});
}
