import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {join} from 'node:path';
import {stack, waitForMissionJob} from './helpers-410.js';
import {createMemoryStore} from '../src/memory-store-factory.js';

// Local JSON-RPC transport boundary. The CLI seats are controlled test doubles;
// the MCP handler, DAG scheduler and SQLite persistence are real.
test('MCP mission persists executor and independent reviewer results locally', async t => {
  const calls = [];
  const patch = 'diff --git a/example.txt b/example.txt\n--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-old\n+new\n';
  const s = await stack(t, {
    cfg: {memoryStore: 'sqlite-wal'},
    caller: async () => assert.fail('Unexpected inference provider dispatch'),
    cliExecutor: async ({task}) => {
      calls.push({role: task.role, cli: task.cli_id, prompt: task.prompt});
      if (task.role === 'worker') return {status: 'completed', content: patch};
      assert.equal(task.role, 'reviewer');
      assert.match(task.prompt, /UNTRUSTED CLI PATCH/);
      assert.ok(task.prompt.includes(patch));
      return {status: 'completed', content: 'Reviewed the supplied patch; no findings.'};
    },
  });
  const project_id = 'project-parity-local';
  const mission_id = 'mission-parity-local';
  await s.memory.initProject(project_id, {workspace: s.root, repository: s.root});
  await s.memory.startMission(project_id, mission_id, {goal: 'Update example and review'});
  const context = {scopes: new Set(['mission:control', 'memory:write', 'memory:read', 'delegate:execute', 'cli:execute']), projectIds: new Set([project_id])};
  const rpc = async (method, params) => JSON.parse(JSON.stringify(await s.rpc(method, JSON.parse(JSON.stringify(params)), context)));
  const listed = await rpc('tools/list', {});
  assert.ok(listed.result.tools.some(tool => tool.name === 'mission_start'));
  const started = await rpc('tools/call', {name: 'mission_start', arguments: {
    project_id, mission_id, goal: 'Update example and review',
    plan: {nodes: [
      {id: 'work', role: 'worker', executor: 'cli', cli_id: 'codex', prompt: 'Propose the change'},
      {id: 'review', role: 'reviewer', executor: 'cli', cli_id: 'claude', prompt: 'Review the supplied change', depends_on: ['work']},
    ]},
  }});
  assert.equal(started.error, undefined);
  assert.ok(!started.result.isError, JSON.stringify(started.result));
  const {job_id} = started.result.structuredContent;
  assert.ok(job_id);
  const status = await waitForMissionJob(s.memory, job_id, {timeoutMs: 15000});
  assert.equal(status.status, 'awaiting_acceptance', JSON.stringify(status));
  assert.deepEqual(calls.map(({role, cli}) => [role, cli]), [['worker', 'codex'], ['reviewer', 'claude']]);
  await access(join(s.stateDir, 'memory.sqlite'));
  // A separate database connection must be able to recover the persisted DAG.
  const reopened = await createMemoryStore({stateDir: s.stateDir, memoryStore: 'sqlite-wal'});
  try {
    const mission = await reopened.getMission(project_id, mission_id);
    assert.equal(mission.dag_state.nodes.work.output, patch);
    assert.equal(mission.dag_state.nodes.work.model, 'codex');
    assert.equal(mission.dag_state.nodes.review.model, 'claude');
    assert.equal(mission.dag_state.nodes.review.output, 'Reviewed the supplied patch; no findings.');
  } finally { reopened.close(); }
});
