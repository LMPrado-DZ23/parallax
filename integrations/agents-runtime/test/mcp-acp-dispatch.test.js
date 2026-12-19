import test from 'node:test';
import assert from 'node:assert/strict';
import {missionStatus} from '../src/mission-manager.js';
import {stack, waitFor} from './helpers-410.js';

const auth = {scopes: new Set(['mission:control', 'memory:write', 'delegate:execute']), identity: 'token:acp-test', authenticated: true};
const args = {project_id: 'mcp-acp', mission_id: 'mission-01', goal: 'Review the authorized workspace',
  plan: {nodes: [{id: 'review-1', title: 'Read-only review', prompt: 'Review the supplied context', executor: 'acp'}]}};

test('mission_start MCP schema and trusted composition dispatch an explicit ACP node', async t => {
  let calls = 0;
  let delegated = 0;
  const s = await stack(t, {acpExecutor: async input => {
    calls++;
    assert.equal(input.task.id, 'review-1');
    assert.equal(input.job.project_id, args.project_id);
    assert.equal(input.job.mission_id, args.mission_id);
    assert.equal(typeof input.signal?.addEventListener, 'function');
    return {status: 'completed', content: 'review complete'};
  }});
  s.router.delegate = async () => { delegated++; return {content: 'wrong route'}; };
  const started = await s.tool('mission_start', args, auth);
  assert.equal(typeof started.job_id, 'string', JSON.stringify(started));
  await waitFor(async () => ['awaiting_acceptance', 'completed', 'failed'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'awaiting_acceptance');
  assert.equal(status.dag.done, 1);
  assert.equal(calls, 1);
  assert.equal(delegated, 0);
});

test('mission_start MCP accepts explicit ACP selection but fails closed without a configured executor', async t => {
  let delegated = 0;
  const s = await stack(t);
  s.router.delegate = async () => { delegated++; return {content: 'must not fall back'}; };
  const started = await s.tool('mission_start', {...args, mission_id: 'mission-no-acp-runtime'}, auth);
  assert.equal(typeof started.job_id, 'string', JSON.stringify(started));
  await waitFor(async () => ['failed', 'completed', 'awaiting_acceptance'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'failed');
  assert.equal(status.reason, 'dag_nodes_failed');
  assert.equal(status.dag.failed, 1);
  assert.equal(delegated, 0);
});

