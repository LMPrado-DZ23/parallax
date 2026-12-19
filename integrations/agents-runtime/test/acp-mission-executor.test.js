import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import path from 'node:path';
import {createAcpDagExecutor, executeAcpMissionTask} from '../src/acp-mission-executor.js';

function task(overrides = {}) {
  return {
    missionId: 'mission-1', taskId: 'task-1', jobId: 'job-1', attemptId: 'attempt-1',
    runtimeId: 'fixture-acp', policy: 'READ_ONLY_REVIEW', workspace: process.cwd(), prompt: 'Review the fixture.',
    deadline: Date.now() + 10_000, budgetMs: 5_000,
    capabilities: [{name: 'fs.readTextFile', mode: 'read'}],
    ...overrides
  };
}

function depsProfile() {
  return {id: 'fixture-acp', version: '1.0.0', executableSha256: 'a'.repeat(64),
    command: process.execPath, args: ['fixture'], env: {NODE_ENV: 'test'},
    isolation: {filesystem: 'read_only', network: 'restricted'}};
}

function pathJoin(...parts) { return path.join(...parts); }

function fixtureAgent({stopReason = 'end_turn', text = 'fixture review', capabilities = {}, failPrompt, cleanup = {sessionCancellationConfirmed: null, processTreeTerminationConfirmed: true}} = {}) {
  const session = new EventEmitter();
  session.agentCapabilities = capabilities;
  const calls = {initialize: 0, newSession: 0, newSessionOptions: null, prompt: 0, close: 0};
  return {
    session, calls,
    async initialize() { calls.initialize++; },
    async newSession(options) { calls.newSession++; calls.newSessionOptions = options; },
    async prompt(_prompt, {signal} = {}) {
      calls.prompt++;
      if (failPrompt) throw failPrompt;
      if (signal?.aborted) throw Object.assign(new Error('cancelled'), {code: 'ABORT_ERR'});
      session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text}});
      return {stopReason};
    },
    async close() { calls.close++; return cleanup; }
  };
}

function dependencies(agent, calls = {}) {
  const runtime = depsProfile();
  return {
    cfg: {},
    createReader: async options => { calls.reader = options; return async () => 'read-only'; },
    resolveRuntime: async id => id === runtime.id ? runtime : null,
    verifyRuntime: async profile => ({...profile, verified: true}),
    startIsolatedProcess: async options => { calls.launch = options; return agent; }
  };
}

test('runs one read-only task, returns correlated bounded text and confirmed cleanup', async () => {
  const agent = fixtureAgent();
  const calls = {};
  const result = await executeAcpMissionTask(task(), dependencies(agent, calls));
  assert.equal(result.status, 'completed');
  assert.equal(result.policy, 'READ_ONLY_REVIEW');
  assert.deepEqual(result.correlation, {missionId: 'mission-1', taskId: 'task-1', jobId: 'job-1', attemptId: 'attempt-1'});
  assert.equal(result.content, 'fixture review');
  assert.equal(result.effect_outcome, 'result_received');
  assert.deepEqual(result.cleanup, {confirmed: true, sessionCancellationConfirmed: null, processTreeTerminationConfirmed: true});
  assert.equal(calls.reader.workspace, task().workspace);
  assert.equal(calls.launch.runtime.command, process.execPath);
  assert.equal(calls.launch.cwd, task().workspace);
  assert.equal(agent.calls.prompt, 1);
  assert.equal(agent.calls.close, 1);
});

test('maps container ACP workspace paths through the host read-only broker', async () => {
  const agent = fixtureAgent();
  const calls = {};
  const deps = dependencies(agent, calls);
  deps.resolveRuntime = async () => ({...depsProfile(), agentWorkspace: '/workspace'});
  let brokerRequest;
  deps.createReader = async () => async request => { brokerRequest = request; return 'masked file'; };
  const result = await executeAcpMissionTask(task(), deps);
  assert.equal(result.status, 'completed');
  assert.equal(agent.calls.newSessionOptions.cwd, '/workspace');
  assert.equal(await calls.launch.readTextFile({path: '/workspace/src/index.js', line: 2}), 'masked file');
  assert.equal(brokerRequest.path, pathJoin(task().workspace, 'src', 'index.js'));
  assert.equal(brokerRequest.line, 2);
});

test('staged ACP execution exposes only the in-memory broker and returns proposals before discarding it', async () => {
  const agent = fixtureAgent();
  const calls = {};
  let discarded = false;
  const proposal = {path: path.join('src', 'index.js'), baseSha256: 'a'.repeat(64), stagedSha256: 'b'.repeat(64), content: 'updated'};
  const deps = dependencies(agent, calls);
  deps.createStagedFilesystem = async () => ({
    readTextFile: async () => 'original',
    writeTextFile: async request => { calls.writeRequest = request; return true; },
    listChanges: () => [proposal],
    discard: () => { discarded = true; }
  });
  agent.prompt = async (_prompt, {signal} = {}) => {
    await calls.launch.writeTextFile({path: path.join(process.cwd(), 'src', 'index.js'), content: 'updated'});
    agent.session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'implementation prepared'}});
    return {stopReason: 'end_turn'};
  };
  const result = await executeAcpMissionTask(task({policy: 'STAGED_EXECUTION', capabilities: [
    {name: 'fs.readTextFile', mode: 'read'}, {name: 'fs.writeTextFile', mode: 'write'}
  ]}), deps);
  assert.equal(result.policy, 'STAGED_EXECUTION');
  assert.deepEqual(result.staged_changes, [proposal]);
  assert.equal(calls.writeRequest.path, path.join(process.cwd(), 'src', 'index.js'));
  assert.equal(discarded, true);
  assert.equal(agent.calls.close, 1);
});

test('container ACP broker mapping rejects paths outside the guest workspace', async () => {
  const agent = fixtureAgent();
  const calls = {};
  const deps = dependencies(agent, calls);
  deps.resolveRuntime = async () => ({...depsProfile(), agentWorkspace: '/workspace'});
  let brokerCalls = 0;
  deps.createReader = async () => async () => { brokerCalls++; return ''; };
  await executeAcpMissionTask(task(), deps);
  for (const requestedPath of ['/etc/passwd', '/workspace/../secret', '/workspace//secret', '/Workspace/secret', 'relative/file', '/workspace\\secret']) {
    await assert.rejects(calls.launch.readTextFile({path: requestedPath}), error => error.code === 'acp_workspace_denied');
  }
  assert.equal(brokerCalls, 0);
});

test('container ACP runtime accepts only the fixed guest workspace root', async () => {
  for (const agentWorkspace of ['/workspace/', '/workspace/subdir', '/work/../space', '\\\\server\\share']) {
    const agent = fixtureAgent();
    const deps = dependencies(agent);
    deps.resolveRuntime = async () => ({...depsProfile(), agentWorkspace});
    let launches = 0;
    deps.startIsolatedProcess = async () => { launches++; return agent; };
    await assert.rejects(executeAcpMissionTask(task(), deps), error => error.code === 'acp_runtime_unverified');
    assert.equal(launches, 0);
  }
});

test('rejects missing/unsupported policy and writable or terminal capability before launch', async t => {
  for (const input of [
    task({policy: 'WRITE'}),
    task({capabilities: [{name: 'fs.writeTextFile', mode: 'write'}]}),
    task({capabilities: [{name: 'terminal', mode: 'execute'}]}),
    task({capabilities: [{name: 'fs.readTextFile', mode: 'read'}, {name: 'process.execute', mode: 'read'}]})
  ]) {
    const agent = fixtureAgent();
    let launches = 0;
    await assert.rejects(executeAcpMissionTask(input, {...dependencies(agent), startIsolatedProcess: async () => { launches++; return agent; }}));
    assert.equal(launches, 0);
  }
  t.diagnostic('invalid policy/capability inputs were rejected before process launch');
});

test('fails closed without a trusted OS-isolated process launcher', async () => {
  const agent = fixtureAgent();
  let readerCalls = 0;
  await assert.rejects(executeAcpMissionTask(task(), {
    ...dependencies(agent), startIsolatedProcess: undefined,
    createReader: async () => { readerCalls++; return async () => ''; }
  }), error => error.code === 'acp_isolation_unavailable' && error.retryAllowed === false);
  assert.equal(readerCalls, 0);
  assert.equal(agent.calls.prompt, 0);
});

test('rejects caller-supplied executable fields and unverified runtime profiles before launch', async () => {
  const agent = fixtureAgent();
  let launches = 0;
  await assert.rejects(executeAcpMissionTask(task({command: process.execPath}), dependencies(agent)),
    error => error.code === 'acp_task_input_invalid' && error.retryAllowed === false);
  await assert.rejects(executeAcpMissionTask(task(), {
    ...dependencies(agent), verifyRuntime: async profile => ({...profile, verified: true, isolation: {filesystem: 'unrestricted', network: 'restricted'}}),
    startIsolatedProcess: async () => { launches++; return agent; }
  }), error => error.code === 'acp_runtime_unverified' && error.retryAllowed === false);
  assert.equal(launches, 0);
});

test('rejects a runtime that advertises terminal capability and still closes it', async () => {
  const agent = fixtureAgent({capabilities: {terminal: true}});
  await assert.rejects(executeAcpMissionTask(task(), dependencies(agent)), error => {
    assert.equal(error.code, 'acp_agent_capability_denied');
    assert.equal(error.retryAllowed, false);
    assert.equal(error.cleanup.confirmed, true);
    return true;
  });
  assert.equal(agent.calls.prompt, 0);
  assert.equal(agent.calls.close, 1);
});

test('marks ambiguous prompt failure non-retryable and requires confirmed cleanup', async () => {
  const agent = fixtureAgent({failPrompt: Object.assign(new Error('request timed out'), {code: 'ETIMEDOUT'})});
  await assert.rejects(executeAcpMissionTask(task(), dependencies(agent)), error => {
    assert.equal(error.code, 'acp_task_failed_or_uncertain');
    assert.equal(error.retryAllowed, false);
    assert.equal(error.effects, 'unknown');
    assert.equal(error.cleanup.processTreeTerminationConfirmed, true);
    return true;
  });
  assert.equal(agent.calls.prompt, 1, 'executor must never retry the task');
});

test('fails closed when process-tree cleanup is not confirmed', async () => {
  const agent = fixtureAgent({cleanup: {sessionCancellationConfirmed: false, processTreeTerminationConfirmed: false}});
  await assert.rejects(executeAcpMissionTask(task(), dependencies(agent)), error => {
    assert.equal(error.code, 'acp_cleanup_unconfirmed');
    assert.equal(error.retryAllowed, false);
    assert.equal(error.cleanup.confirmed, false);
    return true;
  });
});

test('reports caller cancellation only after ACP cancellation and process cleanup are confirmed', async () => {
  const agent = fixtureAgent({cleanup: {sessionCancellationConfirmed: true, processTreeTerminationConfirmed: true}});
  agent.prompt = async (_prompt, {signal}) => new Promise((resolve, reject) => {
    agent.calls.prompt++;
    signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), {code: 'ABORT_ERR'})), {once: true});
  });
  const controller = new AbortController();
  const operation = executeAcpMissionTask(task(), {...dependencies(agent), signal: controller.signal});
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(operation, error => {
    assert.equal(error.code, 'acp_task_cancelled_or_uncertain');
    assert.equal(error.retryAllowed, false);
    assert.deepEqual(error.cleanup, {confirmed: true, sessionCancellationConfirmed: true, processTreeTerminationConfirmed: true});
    return true;
  });
  assert.equal(agent.calls.prompt, 1);
  assert.equal(agent.calls.close, 1);
});

test('does not report cancellation as confirmed when ACP session cancellation is unknown', async () => {
  const agent = fixtureAgent({cleanup: {sessionCancellationConfirmed: null, processTreeTerminationConfirmed: true}});
  agent.prompt = async (_prompt, {signal}) => new Promise((resolve, reject) => {
    agent.calls.prompt++;
    signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), {code: 'ABORT_ERR'})), {once: true});
  });
  const controller = new AbortController();
  const operation = executeAcpMissionTask(task(), {...dependencies(agent), signal: controller.signal});
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(operation, error => error.code === 'acp_cleanup_unconfirmed'
    && error.retryAllowed === false && error.cleanup.confirmed === false);
});

test('caller cancellation during ACP initialization closes the process instead of waiting for the handshake timeout', async () => {
  const agent = fixtureAgent({cleanup: {sessionCancellationConfirmed: true, processTreeTerminationConfirmed: true}});
  agent.initialize = async () => new Promise(() => {});
  const controller = new AbortController();
  const operation = executeAcpMissionTask(task(), {...dependencies(agent), signal: controller.signal});
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(operation, error => error.retryAllowed === false && error.cleanup?.confirmed === true);
  assert.equal(agent.calls.close, 1);
  assert.equal(agent.calls.newSession, 0);
});

test('rejects expired deadline and budget beyond remaining deadline before reader or process start', async () => {
  const agent = fixtureAgent();
  let readerCalls = 0;
  await assert.rejects(executeAcpMissionTask(task({deadline: Date.now() - 1}), {
    ...dependencies(agent), createReader: async () => { readerCalls++; return async () => ''; }
  }));
  await assert.rejects(executeAcpMissionTask(task({deadline: Date.now() + 100, budgetMs: 500}), {
    ...dependencies(agent), createReader: async () => { readerCalls++; return async () => ''; }
  }));
  assert.equal(readerCalls, 0);
});

test('task budget bounds async preflight and prevents launch after a stuck reader', async () => {
  const agent = fixtureAgent();
  let launches = 0;
  await assert.rejects(executeAcpMissionTask(task({deadline: Date.now() + 1000, budgetMs: 30}), {
    ...dependencies(agent), createReader: async () => new Promise(() => {}),
    startIsolatedProcess: async () => { launches++; return agent; }
  }), error => error.retryAllowed === false && error.effects === 'none');
  assert.equal(launches, 0);
});

test('caller cancellation aborts async runtime resolution before process launch', async () => {
  const agent = fixtureAgent();
  const controller = new AbortController();
  let launches = 0;
  const operation = executeAcpMissionTask(task(), {
    ...dependencies(agent), signal: controller.signal,
    resolveRuntime: async () => new Promise(() => {}),
    startIsolatedProcess: async () => { launches++; return agent; }
  });
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(operation, error => error.retryAllowed === false && error.effects === 'none');
  assert.equal(launches, 0);
});

test('task budget during launcher startup awaits confirmed cleanup of a late process handle', async () => {
  const agent = fixtureAgent();
  await assert.rejects(executeAcpMissionTask(task({deadline: Date.now() + 5000, budgetMs: 300}), {
    ...dependencies(agent), startIsolatedProcess: async () => new Promise(resolve => setTimeout(() => resolve(agent), 500))
  }), error => error.code === 'acp_task_cancelled_or_uncertain'
    && error.effects === 'unknown' && error.cleanup.confirmed === true);
  assert.equal(agent.calls.close, 1);
});

test('late launcher cleanup failure is surfaced as unconfirmed instead of being swallowed', async () => {
  const agent = fixtureAgent();
  agent.close = async () => { agent.calls.close++; throw new Error('process tree still alive'); };
  await assert.rejects(executeAcpMissionTask(task({deadline: Date.now() + 5000, budgetMs: 1000}), {
    ...dependencies(agent), startIsolatedProcess: async () => new Promise(resolve => setTimeout(() => resolve(agent), 1300))
  }), error => error.code === 'acp_cleanup_unconfirmed' && error.cleanup.confirmed === false);
  assert.equal(agent.calls.close, 1);
});

test('caller cancellation during launcher startup awaits cleanup of the late process handle', async () => {
  const agent = fixtureAgent();
  const controller = new AbortController();
  const operation = executeAcpMissionTask(task(), {
    ...dependencies(agent), signal: controller.signal,
    startIsolatedProcess: async () => new Promise(resolve => setTimeout(() => resolve(agent), 100))
  });
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(operation, error => error.code === 'acp_task_cancelled_or_uncertain'
    && error.effects === 'unknown' && error.cleanup.confirmed === true);
  assert.equal(agent.calls.close, 1);
});

test('DAG executor adapter maps completed output and uncertain ACP errors to the DAG contract', async () => {
  const completedAgent = fixtureAgent();
  const makeExecutor = agent => createAcpDagExecutor({...dependencies(agent), runtimeId: 'fixture-acp',
    resolveWorkspace: () => process.cwd()});
  const context = {task: {id: 'task-1', attempt_id: 'attempt-1', role: 'reviewer', prompt: 'Review.'},
    job: {id: 'job-1', project_id: 'project-1', mission_id: 'mission-1'}, signal: new AbortController().signal};
  const result = await makeExecutor(completedAgent)(context);
  assert.equal(result.status, 'completed');
  assert.equal(result.content, 'fixture review');
  assert.equal(result.provider, 'acp');

  const uncertainAgent = fixtureAgent({failPrompt: Object.assign(new Error('timed out'), {code: 'ETIMEDOUT'})});
  await assert.rejects(makeExecutor(uncertainAgent)(context), error => error.code === 'provider_effect_unknown');
});
