import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {heuristicSynthesis} from '../src/consensus.js';

const dataset = JSON.parse(readFileSync(new URL('../evaluation/consensus-v1.json', import.meta.url), 'utf8'));

test('evaluation dataset has distinct cases and separate development and holdout splits', () => {
  assert.equal(dataset.version, '1.0.0');
  assert.equal(new Set(dataset.cases.map(item => item.id)).size, dataset.cases.length);
  assert.deepEqual(new Set(dataset.cases.map(item => item.split)), new Set(['development', 'holdout']));
  const fingerprints = dataset.cases.map(item => JSON.stringify(item.responses));
  assert.equal(new Set(fingerprints).size, fingerprints.length);
});

for (const item of dataset.cases) {
  test(`consensus evaluation ${item.split}: ${item.id}`, () => {
    const result = heuristicSynthesis(item.responses);
    const expected = item.expect;
    if (expected.agreement) assert.equal(result.agreement.level, expected.agreement);
    for (const [key, actual] of Object.entries({contradictions: result.contradictions.length,
      divergences: result.possible_divergences.length, common: result.common_claims.length,
      unverified: result.unverified_claims.length})) {
      if (expected[key] !== undefined) assert.equal(actual, expected[key], key);
      const minimum = `min${key[0].toUpperCase()}${key.slice(1)}`;
      if (expected[minimum] !== undefined) assert.ok(actual >= expected[minimum], key);
    }
  });
}
