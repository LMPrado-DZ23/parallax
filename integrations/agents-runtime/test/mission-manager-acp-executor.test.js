import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {missionCancel, missionStart, missionStatus} from '../src/mission-manager.js';
import {createAcpDagExecutor} from '../src/acp-mission-executor.js';
import {stack, waitFor} from './helpers-410.js';

const plan = executor => ({nodes: [{id: 'task-1', title: 'Bounded task', role: 'qa', prompt: 'Inspect this task',
  ...(executor ? {executor} : {})}]});

test('missionStart passes its optional ACP executor through dispatch and completes the ACP node', async t => {
  const s = await stack(t);
  let acpCalls = 0;
  let delegateCalls = 0;
  const session = new EventEmitter();
  session.agentCapabilities = {};
  const acpAgent = {
    session,
    async initialize() {},
    async newSession() {},
    async prompt() {
      acpCalls++;
      session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'ACP result'}});
      return {stopReason: 'end_turn'};
    },
    async close() { return {sessionCancellationConfirmed: null, processTreeTerminationConfirmed: true}; }
  };
  const runtime = {id: 'fixture-acp', version: '1.0.0', executableSha256: 'a'.repeat(64), command: process.execPath,
    args: [], env: {}, isolation: {filesystem: 'read_only', network: 'restricted'}};
  const runAcp = createAcpDagExecutor({cfg: {}, runtimeId: 'fixture-acp', resolveWorkspace: () => process.cwd(),
    resolveRuntime: async () => runtime, verifyRuntime: async value => ({...value, verified: true}),
    createReader: async () => async () => 'fixture workspace contents',
    startIsolatedProcess: async () => acpAgent});
  let acpError;
  const acpExecutor = async input => {
    try { return await runAcp(input); }
    catch (error) { acpError = error; throw error; }
  };
  const router = {...s.router, delegate: async () => { delegateCalls++; return {content: 'delegate path'}; }};
  const started = await missionStart({router, memory: s.memory, acpExecutor},
    {project_id: 'manager-acp', mission_id: 'injected', goal: 'Run ACP task', plan: plan('acp')});

  await waitFor(async () => ['awaiting_acceptance', 'completed', 'failed'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'awaiting_acceptance', JSON.stringify({reason: status.reason, failed: status.failed_nodes, dag: status.dag, error: acpError?.stack}));
  assert.deepEqual(status.dag, {nodes: 1, done: 1, running: 0, pending: 0, failed: 0, skipped: 0});
  assert.equal(acpCalls, 1);
  assert.equal(delegateCalls, 0);
});

test('missionStart fails an ACP node closed without injection and never calls router.delegate', async t => {
  const s = await stack(t);
  let delegateCalls = 0;
  const router = {...s.router, delegate: async () => { delegateCalls++; return {content: 'must not run'}; }};
  const started = await missionStart({router, memory: s.memory},
    {project_id: 'manager-acp', mission_id: 'missing-injection', goal: 'Run ACP task', plan: plan('acp')});

  await waitFor(async () => ['failed', 'completed', 'awaiting_acceptance'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'failed');
  assert.equal(status.reason, 'dag_nodes_failed');
  assert.equal(status.dag.failed, 1);
  assert.equal(delegateCalls, 0);
});

test('missionStart keeps the normal node on router.delegate when an ACP executor is also available', async t => {
  const s = await stack(t);
  let acpCalls = 0;
  let delegateCalls = 0;
  const router = {...s.router, delegate: async () => { delegateCalls++; return {content: 'delegate result'}; }};
  const started = await missionStart({router, memory: s.memory, acpExecutor: async () => {
    acpCalls++;
    return {status: 'completed', content: 'unexpected'};
  }}, {project_id: 'manager-acp', mission_id: 'default-router', goal: 'Run normal task', plan: plan()});

  await waitFor(async () => ['awaiting_acceptance', 'completed', 'failed'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'awaiting_acceptance');
  assert.equal(status.dag.done, 1);
  assert.equal(delegateCalls, 1);
  assert.equal(acpCalls, 0);
});

test('mission cancellation waits for ACP cleanup and exposes unconfirmed cleanup before terminal state', async t => {
  const s = await stack(t);
  let signalExecutorStarted;
  let signalAbortObserved;
  let finishCleanup;
  const executorStarted = new Promise(resolve => { signalExecutorStarted = resolve; });
  const abortObserved = new Promise(resolve => { signalAbortObserved = resolve; });
  const cleanupGate = new Promise(resolve => { finishCleanup = resolve; });
  const started = await missionStart({router: s.router, memory: s.memory, acpExecutor: async ({signal}) => {
    signalExecutorStarted();
    await new Promise(resolve => {
      if (signal.aborted) return resolve();
      signal.addEventListener('abort', resolve, {once: true});
    });
    signalAbortObserved();
    await cleanupGate;
    throw Object.assign(new Error('cleanup not confirmed'), {code: 'acp_cleanup_unconfirmed'});
  }}, {project_id: 'manager-acp', mission_id: 'cancel-cleanup', goal: 'Run ACP task', plan: plan('acp')});

  await executorStarted;
  const cancelling = await missionCancel(s.memory, started.job_id);
  assert.equal(cancelling.status, 'cancelling');
  await abortObserved;
  await new Promise(resolve => setTimeout(resolve, 50));
  const beforeCleanup = await s.memory.getMission('manager-acp', 'cancel-cleanup');
  assert.equal(beforeCleanup.loop_state.status, 'running', 'the mission must not become terminal while ACP cleanup is pending');

  finishCleanup();
  await waitFor(async () => (await missionStatus(s.memory, {job_id: started.job_id})).status === 'cancelled');
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'cancelled');
  assert.deepEqual(status.failed_nodes, [{id: 'task-1', status: 'uncertain', error: 'acp_cleanup_unconfirmed'}]);
  const afterCleanup = await s.memory.getMission('manager-acp', 'cancel-cleanup');
  assert.deepEqual(afterCleanup.loop_state.failed_nodes, status.failed_nodes);
  assert.equal(afterCleanup.task_state.tasks['task-1'].error, 'acp_cleanup_unconfirmed');
});
