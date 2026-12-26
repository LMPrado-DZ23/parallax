import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyComplexity, selectLeastCostCandidate} from '../src/routing-complexity.js';

const req = (overrides = {}) => ({kind: 'inference', capability: 'text', complexityLevel: 2, protocol: 'openai', maxCostUsdPerDispatch: 10, ...overrides});
const candidate = (id, overrides = {}) => ({id, kind: 'inference', capabilities: ['text'], complexityLevels: [1, 2, 3, 4], protocols: ['openai'], authenticated: true, authorized: true, available: true, costUsdPerDispatch: 1, costSource: 'provider_price_table', ...overrides});

test('classifies stable complexity levels and reports unknown bounded signals', () => {
  const zero = {steps: 0, toolCalls: 0, filesTouched: 0, constraints: 0, dependencies: 0, ambiguity: 0, priorFailures: 0, highRiskSignals: []};
  assert.equal(classifyComplexity(zero).level, 1);
  assert.equal(classifyComplexity({...zero, steps: 2, toolCalls: 1, filesTouched: 1, constraints: 1}).level, 2);
  assert.equal(classifyComplexity({...zero, steps: 7}).level, 3);
  assert.equal(classifyComplexity({...zero, steps: 15}).level, 4);
  const partial = classifyComplexity({...zero, steps: -1, toolCalls: 1.2});
  assert.deepEqual(partial.unknownSignals, ['steps', 'toolCalls']);
  assert.equal(partial.level, 2, 'invalid dimensions cannot lower a partial task to simple');
  const unknownRisk = classifyComplexity({...zero, highRiskSignals: ['new_policy_flag']});
  assert.equal(unknownRisk.level, 4, 'unknown risk dimensions must not be treated as low-risk work');
  assert.deepEqual(unknownRisk.unknownRiskSignals, ['new_policy_flag']);
  assert.equal(classifyComplexity({steps: 1}).permissionEffect, 'none');
  assert.equal(classifyComplexity({}).level, 2, 'missing measurements must not be treated as trivial work');
  const missingRisk = classifyComplexity({...zero, highRiskSignals: undefined});
  assert.equal(missingRisk.level, 2, 'missing risk inspection must not produce the lowest routing tier');
  assert.deepEqual(missingRisk.unknownSignals, ['highRiskSignals']);
  const absentRisk = {...zero};
  delete absentRisk.highRiskSignals;
  assert.equal(classifyComplexity(absentRisk).level, 2, 'an omitted risk field is unknown rather than verified clear');
});

test('all score boundaries use the exact seven-signal weights and never downgrade incomplete envelopes', () => {
  const complete = {steps: 0, toolCalls: 0, filesTouched: 0, constraints: 0, dependencies: 0, ambiguity: 0, priorFailures: 0, highRiskSignals: []};
  const cases = [
    [{...complete, steps: 2}, 1], [{...complete, steps: 3}, 2],
    [{...complete, steps: 6}, 2], [{...complete, steps: 7}, 3],
    [{...complete, steps: 14}, 3], [{...complete, steps: 15}, 4],
  ];
  for (const [signals, level] of cases) assert.equal(classifyComplexity(signals).level, level, `score ${signals.steps}`);

  for (const key of Object.keys(complete)) {
    const partial = {...complete};
    delete partial[key];
    assert.ok(classifyComplexity(partial).level >= 2, `missing ${key} must not be treated as level 1`);
    assert.ok(classifyComplexity({...complete, [key]: -1}).level >= 2, `invalid ${key} must not be treated as level 1`);
  }
  const truncatedRisk = classifyComplexity({...complete, highRiskSignals: Array(65).fill('security_boundary_change')});
  assert.equal(truncatedRisk.level, 4);
  assert.equal(truncatedRisk.riskSignalsTruncated, true);
});

test('weighted non-step signals hit the exact 2/3, 6/7 and 14/15 routing boundaries', () => {
  const score = ({steps = 0, toolCalls = 0, filesTouched = 0, constraints = 0, dependencies = 0, ambiguity = 0, priorFailures = 0}) =>
    classifyComplexity({steps, toolCalls, filesTouched, constraints, dependencies, ambiguity, priorFailures, highRiskSignals: []});

  assert.deepEqual([score({toolCalls: 1}).score, score({toolCalls: 1}).level], [2, 1]);
  assert.deepEqual([score({steps: 1, toolCalls: 1}).score, score({steps: 1, toolCalls: 1}).level], [3, 2]);
  assert.deepEqual([score({toolCalls: 3}).score, score({toolCalls: 3}).level], [6, 2]);
  assert.deepEqual([score({steps: 3, toolCalls: 2}).score, score({steps: 3, toolCalls: 2}).level], [7, 3]);
  assert.deepEqual([score({dependencies: 3, toolCalls: 4}).score, score({dependencies: 3, toolCalls: 4}).level], [14, 3]);
  assert.deepEqual([score({priorFailures: 5}).score, score({priorFailures: 5}).level], [15, 4]);
});

test('explicit high-risk signals force the highest band without model-name rules', () => {
  const result = classifyComplexity({steps: 0, highRiskSignals: ['production_change', 'unknown', 'production_change']});
  assert.equal(result.level, 4);
  assert.deepEqual(result.highRiskSignals, ['production_change']);
});

test('selects the least-cost eligible candidate and preserves stable ties', () => {
  const first = candidate('first', {costUsdPerDispatch: 2});
  const tied = candidate('tied', {costUsdPerDispatch: 2});
  const cheap = candidate('cheap', {costUsdPerDispatch: 0.5});
  const result = selectLeastCostCandidate({request: req(), candidates: [first, tied, cheap]});
  assert.equal(result.selected, cheap);
  assert.deepEqual(result.eligible.map(item => item.id), ['cheap', 'first', 'tied']);
  assert.equal(selectLeastCostCandidate({request: req(), candidates: [first, tied]}).selected, first);
  assert.equal(selectLeastCostCandidate({request: req(), candidates: [tied, first]}).selected, first, 'equal cost is stable across discovery order');
  const stableIds = orders => orders.map(items => selectLeastCostCandidate({request: req(), candidates: items}).selected?.id);
  assert.deepEqual(stableIds([[first, tied], [tied, first]]), ['first', 'first']);
});

test('excludes missing, unsupported, unauthenticated, unauthorized, unavailable and over-ceiling candidates', () => {
  const candidates = [
    candidate('cap', {capabilities: undefined}), candidate('class', {complexityLevels: [1]}),
    candidate('protocol', {protocols: ['other']}), candidate('auth', {authenticated: false}),
    candidate('authz', {authorized: false}), candidate('offline', {available: false}),
    candidate('ceiling', {costUsdPerDispatch: 11})
  ];
  const result = selectLeastCostCandidate({request: req(), candidates});
  assert.equal(result.selected, null);
  assert.deepEqual(result.exclusions.map(item => item.reasons[0]), [
    'capability_missing', 'complexity_unsupported', 'protocol_unsupported', 'not_authenticated',
    'not_authorized', 'unavailable', 'cost_over_ceiling'
  ]);
});

test('unknown capability fields and unknown cost never qualify', () => {
  const unknown = candidate('unknown', {capabilities: undefined, costUsdPerDispatch: undefined});
  const result = selectLeastCostCandidate({request: req(), candidates: [unknown]});
  assert.equal(result.selected, null);
  assert.deepEqual(result.exclusions[0].reasons, ['capability_missing', 'cost_unknown']);
});

test('candidate identity is required and truncated risk lists fail to highest complexity', () => {
  const result = selectLeastCostCandidate({request: req(), candidates: [candidate('') ]});
  assert.equal(result.selected, null);
  assert.ok(result.exclusions[0].reasons.includes('invalid_id'));
  const manySignals = [...Array.from({length: 64}, () => 'unknown'), 'security_boundary_change'];
  const classified = classifyComplexity({highRiskSignals: manySignals});
  assert.equal(classified.riskSignalsTruncated, true);
  assert.equal(classified.level, 4);
});

test('risk inspection stays bounded and truncation fails closed even for malformed entries', () => {
  const signals = Array(65).fill('production_change');
  signals[0] = null;
  Object.defineProperty(signals, 64, {get() { throw new Error('outside inspection bound'); }});
  const result = classifyComplexity({steps: 0, highRiskSignals: signals});
  assert.equal(result.level, 4);
  assert.equal(result.riskSignalsTruncated, true);
  assert.ok(result.unknownSignals.includes('highRiskSignals'));
});

test('cost ceiling is inclusive and no eligible candidate returns null with reasons', () => {
  const result = selectLeastCostCandidate({request: req({maxCostUsdPerDispatch: 1}), candidates: [candidate('edge', {costUsdPerDispatch: 1}), candidate('over', {costUsdPerDispatch: 1.01})]});
  assert.equal(result.selected.id, 'edge');
  assert.deepEqual(result.exclusions[0].reasons, ['cost_over_ceiling']);
  assert.equal(selectLeastCostCandidate({request: req(), candidates: []}).selected, null);
});

test('duplicate candidate IDs are excluded so equal-cost routing is independent of discovery order', () => {
  const first = candidate('duplicate', {costUsdPerDispatch: 1});
  const second = candidate('duplicate', {costUsdPerDispatch: 1});
  const fallback = candidate('fallback', {costUsdPerDispatch: 2});

  for (const ordered of [[first, second, fallback], [second, first, fallback]]) {
    const result = selectLeastCostCandidate({request: req(), candidates: ordered});
    assert.equal(result.selected, fallback);
    assert.deepEqual(result.exclusions.slice(0, 2).map(item => item.reasons), [['duplicate_id'], ['duplicate_id']]);
  }
});

test('agent and inference candidates remain distinct kinds', () => {
  const agent = candidate('agent', {kind: 'agent'});
  assert.equal(selectLeastCostCandidate({request: req(), candidates: [agent]}).exclusions[0].reasons[0], 'kind_mismatch');
  assert.equal(selectLeastCostCandidate({request: req({kind: 'agent'}), candidates: [agent]}).selected, agent);
});
