import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';

const registry = {
  cheap: {name: 'cheap', baseURL: 'https://cheap.invalid/v1', apiKey: 'x', defaultModel: 'm', tier: 'free-tier', location: 'cloud', protocol: 'openai', enabled: true},
  local: {name: 'local', baseURL: 'http://127.0.0.1:11434/v1', apiKey: '', defaultModel: 'm', tier: 'local', location: 'local', protocol: 'openai', enabled: true}
};
const signals = {steps: 1, toolCalls: 0, filesTouched: 1, constraints: 0, dependencies: 0, ambiguity: 0, priorFailures: 0, highRiskSignals: []};

test('adaptive routing without declared capabilities never dispatches', async () => {
  const s=await setup({inferenceCapabilities:{}});
  try {
    await assert.rejects(s.router.delegate({mission_id:'no-capabilities',prompt:'work',task_type:'code'}),{code:'no_providers'});
    assert.equal(s.called(),null);
    const event=(await s.router.memory.recentEvents('default','no-capabilities')).find(item=>item.type==='delegation_route_unavailable');
    assert.equal(event?.payload.eligible_targets,0);
  } finally { await fs.rm(s.root,{recursive:true,force:true}); }
});

test('specialist roles route to candidates with the matching declared task capability', async () => {
  for (const [role, type] of [['architect','design'], ['security','security'], ['qa','testing'], ['devops','ops']]) {
    const s = await setup({inferenceCapabilities: {'local:m': {[type]: [1,2,3,4]}}});
    try {
      const result = await s.router.delegate({mission_id: `specialist-${role}`, role, prompt:'Inspect the task', complexity_signals:signals});
      assert.equal(result.provider, 'local');
      const event = (await s.router.memory.recentEvents('default', `specialist-${role}`)).find(e => e.type === 'delegation_route_selected');
      assert.equal(event?.payload.task_type, type);
    } finally { await fs.rm(s.root, {recursive:true, force:true}); }
  }
});

test('adaptive failure escalates once to a strictly stronger eligible route only with confirmed no effect', async () => {
  const s = await setup({inferenceCapabilities: {'local:m': {code:[1,2]}, 'cheap:m': {code:[1,2,3,4]}},
    budget:{callCostUsd:1,dailyCostUsd:10,prices:{'local:m':{input_per_million_usd:0,output_per_million_usd:0},
      'cheap:m':{input_per_million_usd:1,output_per_million_usd:1}}}});
  const calls = [];
  s.router.verificationOf = () => ({inference_verified:true});
  s.router.callTarget = async (target, _messages, options) => {
    await options.beforeDispatch();
    calls.push(target.name);
    if (target.name === 'local') throw Object.assign(new Error('rejected before processing'),
      {kind:'provider_unavailable',effectOutcome:'failed_before_effect'});
    return {content:'ok'};
  };
  let claims = 0;
  try {
    const result = await s.router.delegate({mission_id:'adaptive-escalation',prompt:'code',task_type:'code',complexity_signals:signals,
      claimEscalation:async () => { claims++; return true; }});
    assert.equal(result.provider,'cheap');
    assert.deepEqual(calls,['local','cheap']);
    assert.equal(claims,1);
  } finally { await fs.rm(s.root,{recursive:true,force:true}); }
});

test('adaptive routing never retries an unknown provider outcome', async () => {
  const s = await setup({inferenceCapabilities: {'local:m': {code:[1,2]}, 'cheap:m': {code:[1,2,3,4]}},
    budget:{callCostUsd:1,dailyCostUsd:10,prices:{'local:m':{input_per_million_usd:0,output_per_million_usd:0},
      'cheap:m':{input_per_million_usd:1,output_per_million_usd:1}}}});
  const calls = [];
  s.router.verificationOf = () => ({inference_verified:true});
  s.router.callTarget = async (target, _messages, options) => {
    await options.beforeDispatch();
    calls.push(target.name);
    throw new Error('connection lost after submission');
  };
  try {
    await assert.rejects(s.router.delegate({mission_id:'adaptive-unknown',prompt:'code',task_type:'code',complexity_signals:signals}),
      {code:'provider_effect_unknown'});
    assert.deepEqual(calls,['local']);
  } finally { await fs.rm(s.root,{recursive:true,force:true}); }
});

test('adaptive routing stops on budget denial before any provider dispatch', async () => {
  const s = await setup({inferenceCapabilities: {'local:m': {code:[1,2]}, 'cheap:m': {code:[1,2,3,4]}},
    budget:{callCostUsd:1,dailyCostUsd:10,prices:{'local:m':{input_per_million_usd:0,output_per_million_usd:0},
      'cheap:m':{input_per_million_usd:1,output_per_million_usd:1}}}});
  let calls = 0;
  s.router.verificationOf = () => ({inference_verified:true});
  s.router.budget.admit = async () => ({denied:'synthetic_budget_denial'});
  s.router.callTarget = async () => { calls++; return {content:'unexpected'}; };
  try {
    await assert.rejects(s.router.delegate({mission_id:'adaptive-budget',prompt:'code',task_type:'code',complexity_signals:signals}),
      {code:'budget_exceeded'});
    assert.equal(calls,0);
  } finally { await fs.rm(s.root,{recursive:true,force:true}); }
});
async function setup(overrides = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'parallax-inference-route-'));
  let called = null;
  const sentMessages = [];
  const router = new Router({rotation: ['cheap:m', 'local:m'], policy: 'free-first', adaptiveRouting: true, maxConcurrency: 1,
    maxOutputTokens: 32, inferenceCapabilities: {'cheap:m': {code: [1, 2]}, 'local:m': {code: [1, 2, 3, 4]}}, budget: {callCostUsd: 1,
      prices: {'cheap:m': {input_per_million_usd: 0, output_per_million_usd: 0}}}, ...overrides}, new ProjectMemory(root), {
      registry, caller: async (target, messages) => { called = target.name; sentMessages.push(messages); return {content: 'ok'}; }
    });
  return {router, called: () => called, sentMessages, root};
}

test('adaptive delegate treats missing signals as standard complexity and chooses an eligible priced target', async () => {
  const s = await setup();
  const defaultRoute = await s.router.delegate({mission_id: 'missing-signals', prompt: 'do work', task_type: 'code'});
  assert.equal(defaultRoute.provider, 'local');
  assert.equal(s.called(), 'local');
  const result = await s.router.delegate({mission_id: 'with-signals', prompt: 'do work', task_type: 'code', complexity_signals: signals});
  assert.equal(result.provider, 'local');
  assert.equal(s.called(), 'local');
  const routeEvent = (await s.router.memory.recentEvents('default', 'with-signals')).find(event => event.type === 'delegation_route_selected');
  assert.deepEqual(routeEvent?.payload.complexity_signals, {steps: 1, toolCalls: 0, filesTouched: 1, constraints: 0, dependencies: 0, ambiguity: 0, priorFailures: 0});
  assert.equal(routeEvent?.payload.complexity_score, 2);
  assert.deepEqual(routeEvent?.payload.complexity_unknown_signals, []);
  assert.deepEqual(routeEvent?.payload.complexity_risk_signals, []);
  assert.deepEqual(routeEvent?.payload.complexity_unknown_risk_signals, []);
  assert.equal(routeEvent?.payload.complexity_risk_signals_truncated, false);
  assert.equal(JSON.stringify(routeEvent?.payload).includes('do work'), false, 'routing evidence must not persist the prompt');
  await fs.rm(s.root, {recursive: true, force: true});
});

test('adaptive inference fails closed when cloud verification or known cost is absent', async () => {
  const s = await setup({inferenceCapabilities: {'cheap:m': {code: [1, 2]}}, budget: {callCostUsd: 1, prices: {}}});
  await assert.rejects(s.router.delegate({mission_id: 'unknown-cost', prompt: 'do work', task_type: 'code', complexity_signals: signals}), {code: 'no_providers'});
  assert.equal(s.called(), null);
  const routeEvent = (await s.router.memory.recentEvents('default', 'unknown-cost')).find(event => event.type === 'delegation_route_unavailable');
  assert.equal(routeEvent?.payload.eligible_targets, 0);
  assert.ok(routeEvent?.payload.excluded_targets > 0);
  assert.ok(routeEvent?.payload.exclusion_reason_counts.cost_unknown > 0);
  assert.equal(JSON.stringify(routeEvent?.payload).includes('do work'), false, 'routing failure evidence must not persist the prompt');
  await fs.rm(s.root, {recursive: true, force: true});
});

test('adaptive route audit write failure is explicit and still cannot dispatch a provider', async () => {
  const s = await setup({inferenceCapabilities: {'cheap:m': {code: [1, 2]}}, budget: {callCostUsd: 1, prices: {}}});
  const appendEvent = s.router.memory.appendEvent.bind(s.router.memory);
  s.router.memory.appendEvent = async (projectId, missionId, type, ...rest) => {
    if (type === 'delegation_route_unavailable') throw new Error('synthetic audit storage failure');
    return appendEvent(projectId, missionId, type, ...rest);
  };
  await assert.rejects(s.router.delegate({mission_id: 'route-audit-failure', prompt: 'do work', task_type: 'code', complexity_signals: signals}), error =>
    error.code === 'routing_audit_failed' && /no provider was dispatched/i.test(error.message));
  assert.equal(s.called(), null);
  await fs.rm(s.root, {recursive: true, force: true});
});

test('adaptive routing without a call ceiling admits only zero marginal-cost routes', async () => {
  const priced = await setup({inferenceCapabilities: {'local:m': {code: [1, 2, 3, 4]}}, budget: {
    prices: {'local:m': {input_per_million_usd: 1, output_per_million_usd: 1}}
  }});
  await assert.rejects(priced.router.delegate({mission_id: 'no-default-spend', prompt: 'do work', task_type: 'code', complexity_signals: signals}), {code: 'no_providers'});
  assert.equal(priced.called(), null);
  await fs.rm(priced.root, {recursive: true, force: true});

  const allowed = await setup({inferenceCapabilities: {'local:m': {code: [1, 2, 3, 4]}}, budget: {
    callCostUsd: 1, projectCostUsd: 1, prices: {'local:m': {input_per_million_usd: 1, output_per_million_usd: 1}}
  }});
  const result = await allowed.router.delegate({mission_id: 'explicit-spend-ceiling', prompt: 'do work', task_type: 'code', complexity_signals: signals});
  assert.equal(result.provider, 'local');
  await fs.rm(allowed.root, {recursive: true, force: true});
});

test('complexity level excludes candidates whose operator-declared capability ceiling is too low', async () => {
  const s = await setup({inferenceCapabilities: {'cheap:m': {code: [1, 2]}, 'local:m': {code: [1, 2]}}});
  const highRiskSignals = {...signals, highRiskSignals: ['security_boundary_change']};
  await assert.rejects(s.router.delegate({mission_id: 'high-risk', prompt: 'review', task_type: 'code', complexity_signals: highRiskSignals}), {code: 'no_providers'});
  assert.equal(s.called(), null);
  await fs.rm(s.root, {recursive: true, force: true});
});

test('manual exact target remains usable without adaptive complexity metadata', async () => {
  const s = await setup();
  const result = await s.router.delegate({mission_id: 'manual-target', target: 'local:m', prompt: 'do work', task_type: 'code'});
  assert.equal(result.provider, 'local');
  assert.equal(s.called(), 'local');
  await fs.rm(s.root, {recursive: true, force: true});
});

test('independent reviewer excludes the executor target and removes prior answers from context', async () => {
  const s = await setup();
  s.router.verificationOf = provider => provider === 'cheap' ? {inference_verified: true} : null;
  const contextOptions = [];
  const originalContextFor = s.router.contextFor.bind(s.router);
  s.router.contextFor = async (...args) => {
    contextOptions.push(args[2] || {});
    return originalContextFor(...args);
  };
  await s.router.delegate({mission_id: 'independent-review', target: 'local:m', prompt: 'executor work', task_type: 'code'});
  await s.router.memory.updateMission('default', 'independent-review', {summary: 'EXECUTOR_DERIVED_SUMMARY',
    next_action: 'EXECUTOR_DERIVED_NEXT_ACTION', decisions: ['EXECUTOR_DERIVED_DECISION'],
    known_failures: ['EXECUTOR_DERIVED_FAILURE'], files_changed: ['EXECUTOR_DERIVED_FILE']});
  const review = await s.router.delegate({mission_id: 'independent-review', role: 'reviewer', prompt: 'audit evidence', task_type: 'code',
    independent: true, forbiddenTargets: ['local:m'], complexity_signals: signals});
  assert.equal(review.provider, 'cheap');
  assert.equal(JSON.stringify(s.sentMessages.at(-1)).includes('EXECUTOR_DERIVED_'), false);
  const independentContext = contextOptions.find(options => options.exclude?.includes('recent_outputs'));
  assert.deepEqual(independentContext?.exclude, ['acceptance_criteria', 'decisions', 'invariants', 'tasks', 'files_and_tests',
    'known_failures', 'checkpoint', 'recent_events', 'recent_outputs']);
  const exclusionEvent = (await s.router.memory.recentEvents('default', 'independent-review'))
    .find(event => event.type === 'delegation_independent_targets_excluded');
  assert.equal(exclusionEvent?.payload.forbidden_target_count, 1);
  assert.equal(exclusionEvent?.payload.matched_target_count, 1);
  assert.equal(JSON.stringify(exclusionEvent?.payload).includes('local:m'), false);
  await fs.rm(s.root, {recursive: true, force: true});
});

test('independent review fails closed when every inference target matches an executor target', async () => {
  const s = await setup();
  await assert.rejects(s.router.delegate({mission_id: 'no-independent-route', role: 'reviewer', prompt: 'audit', task_type: 'code',
    independent: true, forbiddenTargets: ['cheap:m', 'local:m']}), {code: 'no_providers'});
  assert.equal(s.called(), null);
  await fs.rm(s.root, {recursive: true, force: true});
});

test('independent review fails closed if target exclusion cannot be journaled', async () => {
  const s = await setup({adaptiveRouting: false});
  const appendEvent = s.router.memory.appendEvent.bind(s.router.memory);
  s.router.memory.appendEvent = async (projectId, missionId, type, ...rest) => {
    if (type === 'delegation_independent_targets_excluded') throw new Error('synthetic journal failure');
    return appendEvent(projectId, missionId, type, ...rest);
  };
  await assert.rejects(s.router.delegate({mission_id: 'independent-audit-failure', role: 'reviewer', prompt: 'audit', task_type: 'code',
    independent: true, forbiddenTargets: ['local:m']}), error => error.code === 'routing_audit_failed' && /no provider was dispatched/i.test(error.message));
  assert.equal(s.called(), null);
  await fs.rm(s.root, {recursive: true, force: true});
});

test('adaptive cost ceiling includes mission context before selecting a route', async () => {
  const s = await setup({inferenceCapabilities: {'local:m': {code: [1, 2, 3, 4]}}, budget: {
    callCostUsd: 0.01, prices: {'local:m': {input_per_million_usd: 1, output_per_million_usd: 0}}
  }});
  try {
    s.router.contextFor = async () => 'x'.repeat(80000);
    await assert.rejects(s.router.delegate({mission_id: 'large-context-cost', prompt: 'short', task_type: 'code',
      complexity_signals: signals}), {code: 'no_providers'});
    assert.equal(s.called(), null);
    const event = (await s.router.memory.recentEvents('default', 'large-context-cost'))
      .find(item => item.type === 'delegation_route_unavailable');
    assert.ok(event?.payload.exclusion_reason_counts.cost_over_ceiling > 0);
  } finally { await fs.rm(s.root, {recursive: true, force: true}); }
});
