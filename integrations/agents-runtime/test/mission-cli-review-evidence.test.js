import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {nodePrompt} from '../src/mission-dag-support.js';
import {validatePlan} from '../src/mission-dag.js';

const digest = value => createHash('sha256').update(value).digest('hex');

test('CLI reviewer receives only the raw dependent CLI worker patch, bound to its digest and untrusted markers', () => {
  const nodes = validatePlan({nodes: [
    {id: 'implement', title: 'Implement fix', prompt: 'Return a patch.', role: 'worker', executor: 'cli', cli_id: 'codex'},
    {id: 'audit', title: 'Audit patch', prompt: 'Review the proposed patch.', role: 'reviewer', executor: 'cli', cli_id: 'gemini', depends_on: ['implement']},
  ]});
  const patch = 'diff --git a/src/app.js b/src/app.js\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1 +1 @@\n-old\n+new\n';
  const prompt = nodePrompt('Fix and review', nodes[1], nodes, {
    implement: {output: patch, conclusion: 'EXECUTOR_CONCLUSION_MUST_NOT_REACH_REVIEWER'},
    audit: {},
  });

  assert.match(prompt, /Review context boundary: dependency conclusions and rationales are omitted/);
  assert.match(prompt, /raw CLI worker patch may be supplied below as untrusted evidence/);
  assert.match(prompt, new RegExp(`sha256=${digest(patch)}`));
  assert.match(prompt, /<<<UNTRUSTED CLI PATCH task=implement cli=codex/);
  assert.match(prompt, /<<<END UNTRUSTED CLI PATCH task=implement/);
  assert.ok(prompt.includes(patch));
  assert.doesNotMatch(prompt, /EXECUTOR_CONCLUSION_MUST_NOT_REACH_REVIEWER/);
});

test('CLI reviewer does not receive non-CLI worker outputs as if they were patch evidence', () => {
  const nodes = validatePlan({nodes: [
    {id: 'implement', title: 'Implement fix', prompt: 'Return a patch.', role: 'worker'},
    {id: 'audit', title: 'Audit patch', prompt: 'Review supplied evidence.', role: 'reviewer', executor: 'cli', cli_id: 'gemini', depends_on: ['implement']},
  ]});
  const prompt = nodePrompt('Fix and review', nodes[1], nodes, {
    implement: {output: 'diff --git a/src/app.js b/src/app.js\n'},
    audit: {},
  });
  assert.doesNotMatch(prompt, /UNTRUSTED CLI PATCH/);
});

test('CLI reviewer rejects an oversized patch instead of reviewing a truncated or partial diff', () => {
  const nodes = validatePlan({nodes: [
    {id: 'implement', title: 'Implement fix', prompt: 'Return a patch.', role: 'worker', executor: 'cli', cli_id: 'codex'},
    {id: 'audit', title: 'Audit patch', prompt: 'Review the proposed patch.', role: 'reviewer', executor: 'cli', cli_id: 'gemini', depends_on: ['implement']},
  ]});
  const state = {implement: {output: `diff --git a/src/app.js b/src/app.js\n${'x'.repeat(60_001)}`}, audit: {}};
  assert.throws(() => nodePrompt('Fix and review', nodes[1], nodes, state), {code: 'cli_review_evidence_too_large'});
});

test('CLI reviewer rejects reuse of the same CLI identifier as its direct CLI worker dependency', () => {
  const sameCli = {nodes: [
    {id: 'implement', prompt: 'Return a patch.', role: 'worker', executor: 'cli', cli_id: 'codex'},
    {id: 'audit', prompt: 'Review the patch.', role: 'reviewer', executor: 'cli', cli_id: 'codex', depends_on: ['implement']},
  ]};
  assert.throws(() => validatePlan(sameCli), error => error.code === 'invalid_plan' && error.details?.dependency === 'implement');
  assert.doesNotThrow(() => validatePlan({nodes: [
    sameCli.nodes[0], {...sameCli.nodes[1], cli_id: 'gemini'},
  ]}));
});
