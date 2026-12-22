import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {explainRouting} from '../src/insight-tools.js';

test('routing explanation reports a dry-run complexity choice without dispatching', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'parallax-inference-explain-'));
  let calls = 0;
  const registry = {local: {name: 'local', baseURL: 'http://127.0.0.1:11434/v1', apiKey: '', defaultModel: 'm', tier: 'local', location: 'local', protocol: 'openai', enabled: true}};
  const router = new Router({rotation: ['local:m'], adaptiveRouting: true, inferenceCapabilities: {'local:m': {general: [1, 2, 3, 4]}}, budget: {prices: {}}, maxConcurrency: 1}, new ProjectMemory(root), {registry, caller: async () => { calls++; return {content: 'ok'}; }});
  const prompt = 'Implement this detailed change. '.repeat(500);
  const complexity_signals = {steps: 0, toolCalls: 0, filesTouched: 0, constraints: 0, dependencies: 0, ambiguity: 0, priorFailures: 0, highRiskSignals: []};
  const result = await explainRouting(router, {prompt, complexity_signals});
  assert.equal(result.complexity_route.dry_run, true);
  assert.equal(result.complexity_route.selected, 'local:m');
  assert.equal(calls, 0);
  const dispatched = await router.delegate({mission_id: 'same-input-route', prompt, task_type: 'general', complexity_signals});
  assert.equal(`${dispatched.provider}:${dispatched.model}`, result.complexity_route.selected);
  assert.equal(calls, 1);
  await fs.rm(root, {recursive: true, force: true});
});
