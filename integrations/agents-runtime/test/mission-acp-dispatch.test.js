import test from 'node:test';
import assert from 'node:assert/strict';
import {stack} from './helpers-410.js';
import {initialDagState, planHash, runDag, validatePlan} from '../src/mission-dag.js';

async function makeJob(t, plan) {
  const s = await stack(t);
  const nodes = validatePlan(plan);
  const hash = planHash(nodes);
  await s.memory.startMission('acp-project', 'acp-mission', {goal: 'test dispatch'});
  return {s, nodes, job: {id: 'acp-job', project_id: 'acp-project', mission_id: 'acp-mission', goal: 'test dispatch',
    nodes, plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false}};
}

const stopError = () => Object.assign(new Error('cancelled'), {code: 'cancelled'});

test('explicit ACP node invokes injected executor with task data only', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'acp-task', prompt: 'inspect safely', executor: 'acp'}]});
  let calls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => assert.fail('delegate must not run')},
    acpExecutor: async input => {
      calls++;
      assert.equal(input.task.id, 'acp-task');
      assert.match(input.task.prompt, /inspect safely/);
      assert.equal(Object.hasOwn(input.task, 'command'), false);
      assert.equal(Object.hasOwn(input.task, 'args'), false);
      assert.equal(Object.hasOwn(input.task, 'env'), false);
      return {status: 'completed', content: 'ACP result'};
    }, stopError});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(calls, 1);
  assert.equal(job.dag['acp-task'].output, 'ACP result');
});

test('ACP executor error fails the task without falling back to delegate', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'acp-task', prompt: 'inspect', executor: 'acp'}]});
  let delegated = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegated++; return {content: 'wrong path'}; }},
    acpExecutor: async () => { throw new Error('ACP launch failed'); }, stopError});
  assert.equal(result.status, 'failed');
  assert.equal(delegated, 0);
  assert.equal(job.dag['acp-task'].status, 'failed');
});

test('unknown ACP outcome is uncertain and never retried through delegate', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'acp-task', prompt: 'inspect', executor: 'acp', max_attempts: 3}]});
  let delegated = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegated++; return {content: 'wrong path'}; }},
    acpExecutor: async () => ({status: 'unknown'}), stopError});
  assert.equal(result.status, 'failed');
  assert.equal(result.failed_nodes[0].status, 'uncertain');
  assert.equal(job.dag['acp-task'].attempts, 1);
  assert.equal(delegated, 0);
});

test('default node keeps existing delegate behavior', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'regular', prompt: 'normal task'}]});
  let delegated = 0;
  let acpCalls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegated++; return {content: 'delegate result'}; }},
    acpExecutor: async () => { acpCalls++; return {status: 'completed', content: 'unexpected'}; }, stopError});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(delegated, 1);
  assert.equal(acpCalls, 0);
  assert.equal(job.dag.regular.output, 'delegate result');
});

