import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.js';

test('parses exact-target task complexity levels and rejects malformed maps', () => {
  const parsed = config({DZ23_INFERENCE_CAPABILITIES: '{"p:m":{"code":[1,2,4]}}'});
  assert.deepEqual(parsed.inferenceCapabilities, {'p:m': {code: [1, 2, 4]}});
  const invalid = config({DZ23_INFERENCE_CAPABILITIES: '{"p":{"unknown":[1,4]}}'});
  assert.equal(Object.keys(invalid.inferenceCapabilities).length, 0);
  assert.ok(invalid.configIssues.some(issue => issue.variable === 'DZ23_INFERENCE_CAPABILITIES'));
  const duplicate = config({DZ23_INFERENCE_CAPABILITIES: '{"p:m":{"code":[1,1]}}'});
  assert.ok(duplicate.configIssues.some(issue => issue.variable === 'DZ23_INFERENCE_CAPABILITIES'));
});
