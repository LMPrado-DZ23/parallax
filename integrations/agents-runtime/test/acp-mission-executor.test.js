import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import path from 'node:path';
import {createAcpDagExecutor, executeAcpMissionTask} from '../src/acp-mission-executor.js';
import {validateAcpRouteEscalation} from '../src/mission-dag-support.js';
import {raceAbort, closeAgent, withTimeout} from '../src/acp-execution-lifecycle.js';
import {NativeSessionHandles} from '../src/native-session-handles.js';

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
const sha = value => createHash('sha256').update(value).digest('hex');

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

test('trusted native session scope binds runtime and rejects cross-project reuse', async () => {
  const vault = new NativeSessionHandles();
  const agent = fixtureAgent({capabilities:{loadSession:true}});
  agent.newSession = async () => 'native-secret';
  const loaded = [];
  agent.loadSession = async id => loaded.push(id);
  let continuity;
  const nativeSession = {vault, principal:'local-user', account:'account', project:'project-a', host:'parallax',
    ttlMs:10000, onContinuity:value => { continuity = value; }};
  await executeAcpMissionTask(task(), {...dependencies(agent), nativeSession});
  assert.equal(continuity.continuity, 'NATIVE_HANDLE');
  assert.ok(!JSON.stringify(continuity).includes('native-secret'));
  const handle = continuity.handle;
  await assert.rejects(executeAcpMissionTask(task(), {...dependencies(agent), nativeSession:{...nativeSession, handle, project:'project-b'}}));
  assert.deepEqual(loaded, []);
  await executeAcpMissionTask(task(), {...dependencies(agent), nativeSession:{...nativeSession, handle}});
  assert.deepEqual(loaded, ['native-secret']);
});

test('drains in-flight staged writes before accepting an agent response and seals the broker', async () => {
  const agent = fixtureAgent();
  const changes = [];
  let broker;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const deps = dependencies(agent);
  deps.createStagedFilesystem = async () => ({readTextFile:async()=>'',
    writeTextFile:async request=>{ await gate; changes.push(request.content); },
    listChanges:()=>[...changes], discard:async()=>{}});
  deps.startIsolatedProcess = async options => { broker=options.writeTextFile; return agent; };
  agent.prompt = async () => {
    void broker({path:'example',content:'staged'});
    setTimeout(release, 25);
    agent.session.emit('update',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'done'}});
    return {stopReason:'end_turn'};
  };
  const result = await executeAcpMissionTask(task({policy:'STAGED_EXECUTION', capabilities:[
    {name:'fs.readTextFile',mode:'read'},{name:'fs.writeTextFile',mode:'write'}]}), deps);
  assert.deepEqual(result.staged_changes,['staged']);
  assert.throws(()=>broker({path:'example',content:'late'}), error=>error.code==='acp_capability_denied');
});

test('a rejected broker write prevents accepting an otherwise successful response', async () => {
  const agent = fixtureAgent();
  let broker;
  const deps = dependencies(agent);
  deps.createStagedFilesystem = async () => ({readTextFile:async()=>'',
    writeTextFile:async()=>{throw new Error('write denied');}, listChanges:()=>[], discard:async()=>{}});
  deps.startIsolatedProcess = async options => { broker=options.writeTextFile; return agent; };
  agent.prompt = async () => {
    await broker({path:'example',content:'staged'}).catch(()=>{});
    agent.session.emit('update',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'done'}});
    return {stopReason:'end_turn'};
  };
  await assert.rejects(executeAcpMissionTask(task({policy:'STAGED_EXECUTION',capabilities:[
    {name:'fs.readTextFile',mode:'read'},{name:'fs.writeTextFile',mode:'write'}]}),deps),
    error=>error.code==='acp_task_failed_or_uncertain' && error.cleanup?.confirmed===true);
});

test('requires a dispatch claim for each prompt, including structured correction', async () => {
  const agent = fixtureAgent({text:'invalid'});
  let claims = 0;
  await assert.rejects(executeAcpMissionTask(task({outputSchema:{type:'object'}}), {
    ...dependencies(agent), claimDispatch:async () => ++claims === 1
  }), error => error.code === 'acp_dispatch_limit' && error.cleanup?.confirmed === true);
  assert.equal(claims, 2);
  assert.equal(agent.calls.prompt, 1);
  assert.equal(agent.calls.close, 1);
});

test('does not dispatch when the initial claim is denied or cancelled', async () => {
  const agent = fixtureAgent();
  await assert.rejects(executeAcpMissionTask(task(), {...dependencies(agent), claimDispatch:async () => false}),
    error => error.code === 'acp_dispatch_limit');
  assert.equal(agent.calls.prompt, 0);
  const cancelled = fixtureAgent();
  const controller = new AbortController();
  await assert.rejects(executeAcpMissionTask(task(), {...dependencies(cancelled), signal:controller.signal,
    claimDispatch:async () => { controller.abort(); return true; }}), () => true);
  assert.equal(cancelled.calls.prompt, 0);
});

test('corrects invalid structured output once within the same isolated session', async () => {
  const agent = fixtureAgent();
  const prompts = [];
  agent.prompt = async prompt => {
    prompts.push(prompt);
    agent.session.emit('update', {sessionUpdate:'agent_message_chunk', content:{type:'text',text:prompts.length === 1 ? 'invalid' : '{"ok":true}'}});
    return {stopReason:'end_turn'};
  };
  const result = await executeAcpMissionTask(task({outputSchema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']}}), dependencies(agent));
  assert.equal(result.content, '{"ok":true}');
  assert.equal(prompts.length, 2);
  assert.equal(agent.calls.close, 1);
  assert.match(prompts[1], /Previous response/);
});

test('stops after one failed structured correction and confirms cleanup', async () => {
  const agent = fixtureAgent({text:'still invalid'});
  await assert.rejects(executeAcpMissionTask(task({outputSchema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']}}), dependencies(agent)),
    error => error.code === 'acp_structured_output_invalid' && error.cleanup?.confirmed === true);
  assert.equal(agent.calls.prompt, 2);
  assert.equal(agent.calls.close, 1);
});

test('does not correct or escalate invalid output with staged changes', async () => {
  const agent = fixtureAgent({text: 'invalid'});
  const deps = dependencies(agent);
  let discarded = false;
  deps.createStagedFilesystem = async () => ({readTextFile: async () => '', writeTextFile: async () => true,
    listChanges: () => [{path: 'changed.js'}], discard: async () => { discarded = true; }});
  await assert.rejects(executeAcpMissionTask(task({policy: 'STAGED_EXECUTION', outputSchema: {type: 'object'},
    capabilities: [{name: 'fs.readTextFile', mode: 'read'}, {name: 'fs.writeTextFile', mode: 'write'}]}), deps),
  error => error.code === 'acp_task_failed_or_uncertain' && error.effects === 'unknown' && error.cleanup?.confirmed);
  assert.equal(agent.calls.prompt, 1);
  assert.equal(discarded, true);
});

test('structured correction shares the deadline and cannot access files', async () => {
  const agent = fixtureAgent();
  const calls = {};
  let turns = 0;
  agent.prompt = async (_prompt, options) => {
    turns++;
    assert.ok(options.timeoutMs > 0 && options.timeoutMs <= 5000);
    if (turns === 2) await assert.rejects(async () => calls.launch.readTextFile({path: 'anything'}),
      error => error.code === 'acp_capability_denied');
    if (turns === 2) agent.session.emit('update', {sessionUpdate:'agent_message_chunk', content:{type:'text', text:'{}'}});
    return {stopReason:'end_turn'};
  };
  const result = await executeAcpMissionTask(task({outputSchema: {type:'object'}}), dependencies(agent, calls));
  assert.equal(result.content, '{}');
  assert.equal(turns, 2);
});

test('a prelaunch error with failed workspace cleanup cannot authorize fallback', async () => {
  const agent = fixtureAgent();
  let fallback = 0;
  const executor = createAcpDagExecutor({...dependencies(agent), runtimeId:'primary-v1', resolveWorkspace:()=>process.cwd(),
    routeDecisionSha256:'f'.repeat(64), resolveRuntimeId:({task}) => {
      if (task.attempt === 2) { fallback++; return 'fallback-v1'; }
      return 'primary-v1';
    }, createStagedFilesystem:async()=>({readTextFile:async()=>'', writeTextFile:async()=>true, listChanges:()=>[],
      discard:async()=>{throw new Error('discard failed');}}),
    resolveRuntime:async()=>null});
  await assert.rejects(executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'worker',prompt:'Execute',claimDispatch:async()=>true,recordRouteAttempt:async()=>{}},
    job:{id:'job-1',mission_id:'mission-1'}}));
  assert.equal(fallback, 0);
});

test('never corrects structured output after staged changes', async () => {
  const agent = fixtureAgent({text:'invalid'});
  const deps = dependencies(agent);
  deps.createStagedFilesystem = async () => ({readTextFile:async () => '',writeTextFile:async () => true,
    listChanges:() => [{path:'changed.js'}],discard:async () => {}});
  await assert.rejects(executeAcpMissionTask(task({policy:'STAGED_EXECUTION',outputSchema:{type:'object'},capabilities:[
    {name:'fs.readTextFile',mode:'read'},{name:'fs.writeTextFile',mode:'write'}]}), deps),
    error => error.effects === 'unknown');
  assert.equal(agent.calls.prompt, 1);
  assert.equal(agent.calls.close, 1);
});

test('denies broker writes during structured correction', async () => {
  const agent = fixtureAgent();
  const calls = {};
  const deps = dependencies(agent, calls);
  let writes = 0, prompts = 0;
  deps.createStagedFilesystem = async () => ({readTextFile:async () => '',writeTextFile:async () => {writes++;},
    listChanges:() => [],discard:async () => {}});
  agent.prompt = async () => {
    prompts++;
    if (prompts === 2) await assert.rejects(async () => calls.launch.writeTextFile({path:'ignored'}), {code:'acp_capability_denied'});
    agent.session.emit('update',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:prompts === 1 ? 'invalid' : '{}'}});
    return {stopReason:'end_turn'};
  };
  await executeAcpMissionTask(task({policy:'STAGED_EXECUTION',outputSchema:{type:'object'},capabilities:[
    {name:'fs.readTextFile',mode:'read'},{name:'fs.writeTextFile',mode:'write'}]}), deps);
  assert.equal(prompts, 2);
  assert.equal(writes, 0);
});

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
  let mapped;
  const prompt = agent.prompt.bind(agent);
  agent.prompt = async (...args) => {
    mapped = await calls.launch.readTextFile({path: '/workspace/src/index.js', line: 2});
    return prompt(...args);
  };
  const result = await executeAcpMissionTask(task(), deps);
  assert.equal(result.status, 'completed');
  assert.equal(agent.calls.newSessionOptions.cwd, '/workspace');
  assert.equal(mapped, 'masked file');
  await assert.rejects(calls.launch.readTextFile({path:'/workspace/src/index.js'}), error=>error.code==='acp_capability_denied');
  assert.equal(brokerRequest.path, pathJoin(task().workspace, 'src', 'index.js'));
  assert.equal(brokerRequest.line, 2);
});

test('read-only ACP auditor can inspect immutable baseline and staged review artifacts through virtual paths', async () => {
  const agent = fixtureAgent();
  const calls = {workspaceReads: []};
  const baseContent = 'before one\nbefore two\n';
  const content = 'after one\nafter two\n';
  const reviewChanges = [{path: 'src/review.js', baseContent, content, baseSha256: sha(baseContent), stagedSha256: sha(content)}];
  const deps = dependencies(agent, calls);
  deps.resolveRuntime = async id => id === 'fixture-acp' ? {...depsProfile(), agentWorkspace: '/workspace'} : null;
  deps.createReader = async () => async request => { calls.workspaceReads.push(request); return 'original workspace'; };
  agent.prompt = async (_prompt, {signal} = {}) => {
    calls.baseline = await calls.launch.readTextFile({path: '/workspace/.parallax-review/baseline/src/review.js'});
    calls.staged = await calls.launch.readTextFile({path: '/workspace/.parallax-review/staged/src/review.js', line: 2, limit: 1});
    calls.normal = await calls.launch.readTextFile({path: '/workspace/src/other.js'});
    await assert.rejects(calls.launch.readTextFile({path: '/workspace/.parallax-review/staged/../other.js'}), {code: 'acp_workspace_denied'});
    await assert.rejects(calls.launch.readTextFile({path: '/workspace/.parallax-review/staged/src/not-in-review.js'}), {code: 'acp_workspace_denied'});
    agent.session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'reviewed the diff'}});
    assert.equal(signal?.aborted, false);
    return {stopReason: 'end_turn'};
  };
  const result = await executeAcpMissionTask(task({reviewChanges}), deps);
  assert.equal(result.status, 'completed');
  assert.equal(calls.baseline, baseContent);
  assert.equal(calls.staged, 'after two');
  assert.equal(calls.normal, 'original workspace');
  assert.equal(calls.workspaceReads.length, 1);
  assert.equal(calls.workspaceReads[0].path, pathJoin(task().workspace, 'src', 'other.js'));
  assert.equal(calls.launch.writeTextFile, undefined, 'reviewer receives no write capability');
});

test('review artifacts require read-only policy and verified baseline hashes', async () => {
  const baseContent = 'before';
  const content = 'after';
  const reviewChanges = [{path: 'src/review.js', baseContent, content, baseSha256: sha(baseContent), stagedSha256: sha(content)}];
  await assert.rejects(executeAcpMissionTask(task({policy: 'STAGED_EXECUTION', capabilities: [
    {name: 'fs.readTextFile', mode: 'read'}, {name: 'fs.writeTextFile', mode: 'write'}], reviewChanges}), dependencies(fixtureAgent())),
    {code: 'acp_capability_denied'});
  const noBaseline = [{path: 'src/review.js', content, baseSha256: sha(baseContent), stagedSha256: sha(content)}];
  await assert.rejects(executeAcpMissionTask(task({reviewChanges: noBaseline}), dependencies(fixtureAgent())),
    {code: 'acp_review_artifacts_invalid'});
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

test('synchronous or asynchronous staged filesystem discard failure prevents successful return', async () => {
  for (const discard of [
    () => { throw new Error('sync discard failed'); },
    async () => { throw new Error('async discard failed'); },
  ]) {
    const agent = fixtureAgent();
    const deps = dependencies(agent);
    deps.createStagedFilesystem = async () => ({
      readTextFile: async () => 'original', writeTextFile: async () => true,
      listChanges: () => [], discard
    });
    await assert.rejects(executeAcpMissionTask(task({policy: 'STAGED_EXECUTION', capabilities: [
      {name: 'fs.readTextFile', mode: 'read'}, {name: 'fs.writeTextFile', mode: 'write'}
    ]}), deps), error => error.code === 'acp_workspace_cleanup_unconfirmed');
  }
});

test('asynchronous read-only reader close failure prevents successful return and is recorded', async () => {
  const agent = fixtureAgent();
  const deps = dependencies(agent);
  deps.createReader = async () => {
    const reader = async () => 'read-only';
    reader.close = async () => { throw new Error('reader close failed'); };
    return reader;
  };
  await assert.rejects(executeAcpMissionTask(task(), deps), error => error.code === 'acp_workspace_cleanup_unconfirmed'
    && error.workspace_cleanup?.confirmed === false && error.workspace_cleanup.failures.includes('unknown'));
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
  const context = {task: {id: 'task-1', attempt_id: 'attempt-1', role: 'reviewer', prompt: 'Review.', claimDispatch:async()=>true, recordRouteAttempt:async()=>{}},
    job: {id: 'job-1', project_id: 'project-1', mission_id: 'mission-1'}, signal: new AbortController().signal};
  const result = await makeExecutor(completedAgent)(context);
  assert.equal(result.status, 'completed');
  assert.equal(result.content, 'fixture review');
  assert.equal(result.provider, 'acp');

  const baseContent = 'before\n';
  const content = 'after\n';
  const reviewChanges = [{path: 'src/review.js', baseContent, content,
    baseSha256: sha(baseContent), stagedSha256: sha(content)}];
  const reviewAgent = fixtureAgent();
  const reviewCalls = {};
  const reviewDependencies = dependencies(reviewAgent, reviewCalls);
  reviewDependencies.resolveRuntime = async id => id === 'fixture-acp'
    ? {...depsProfile(), agentWorkspace: '/workspace'} : null;
  reviewDependencies.startIsolatedProcess = async options => {
    reviewCalls.launch = options;
    reviewCalls.baseline = await options.readTextFile({path: '/workspace/.parallax-review/baseline/src/review.js'});
    reviewCalls.staged = await options.readTextFile({path: '/workspace/.parallax-review/staged/src/review.js'});
    return reviewAgent;
  };
  const reviewContext = {...context, task: {...context.task, prompt: 'Audit only.', review_changes: reviewChanges}};
  await createAcpDagExecutor({...reviewDependencies, runtimeId: 'fixture-acp',
    resolveWorkspace: () => process.cwd()})(reviewContext);
  assert.equal(reviewCalls.baseline, baseContent);
  assert.equal(reviewCalls.staged, content);
  assert.equal(reviewCalls.launch.writeTextFile, undefined);
  assert.equal(reviewAgent.calls.prompt, 1);

  const uncertainAgent = fixtureAgent({failPrompt: Object.assign(new Error('timed out'), {code: 'ETIMEDOUT'})});
  await assert.rejects(makeExecutor(uncertainAgent)(context), error => error.code === 'provider_effect_unknown');
});

function structuredFallbackFixture({networkDisabled = true, cleanup, dispatchLimit = 3, write = false} = {}) {
  const primary = fixtureAgent({text:'invalid', cleanup});
  const fallback = fixtureAgent({text:'{"ok":true}'});
  const launches = [], events = [];
  let dispatches = 0;
  let writer;
  if (write) primary.prompt = async () => {
    await writer({path:'value.txt',content:'changed'});
    primary.session.emit('update',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'invalid'}});
    return {stopReason:'end_turn'};
  };
  const changes = [];
  const executor = createAcpDagExecutor({cfg:{},runtimeId:'primary-v1',networkDisabled,
    resolveWorkspace:()=>process.cwd(),routeDecisionSha256:'f'.repeat(64),
    resolveRuntimeId:({task})=>task.attempt===2?'fallback-v1':'primary-v1',
    resolveRuntime:async id=>({...depsProfile(),id}), verifyRuntime:async profile=>({...profile,verified:true}),
    createReader:async()=>async()=>'',
    createStagedFilesystem:async()=>({readTextFile:async()=>'',writeTextFile:async value=>{changes.push(value);},
      listChanges:()=>changes,discard:async()=>{}}),
    startIsolatedProcess:async options=>{launches.push(options.runtime.id);writer=options.writeTextFile;
      return options.runtime.id==='primary-v1'?primary:fallback;}});
  const run=(overrides={})=>executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'worker',prompt:'Return JSON',
    output_schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']},
    claimDispatch:async()=>++dispatches<=dispatchLimit,recordRouteAttempt:async event=>events.push(event),...overrides},
    job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'},signal:new AbortController().signal});
  return {run,primary,fallback,launches,events,dispatches:()=>dispatches};
}

test('native continuity receives the actual profile and attempt on escalation', async () => {
  const primary = fixtureAgent({text:'invalid'}), fallback = fixtureAgent({text:'{"ok":true}'});
  const observed = [];
  const executor = createAcpDagExecutor({cfg:{}, runtimeId:'primary-v1', networkDisabled:true,
    resolveWorkspace:()=>process.cwd(), routeDecisionSha256:'f'.repeat(64),
    resolveRuntimeId:({task})=>task.attempt===2?'fallback-v1':'primary-v1',
    resolveRuntime:async id=>({...depsProfile(),id}), verifyRuntime:async profile=>({...profile,verified:true}),
    createReader:async()=>async()=>'', startIsolatedProcess:async({runtime})=>runtime.id==='primary-v1'?primary:fallback,
    resolveNativeSession:context=>{observed.push([context.runtimeId,context.task.attempt,context.task.attempt_id]); return undefined;}});
  let dispatches = 0;
  await executor({job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'}, task:{id:'task-1',attempt:1,
    attempt_id:'attempt-1',role:'reviewer',prompt:'Return JSON',output_schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']},
    claimDispatch:async()=>{dispatches++;return true;},recordRouteAttempt:async()=>true}});
  assert.deepEqual(observed,[['primary-v1',1,'attempt-1'],['fallback-v1',2,'attempt-1:fallback']]);
  assert.equal(dispatches,3);
});

test('structured correction precedes a single verified no-effect fallback', async () => {
  const f=structuredFallbackFixture();
  const result=await f.run();
  assert.equal(f.primary.calls.prompt,2);
  assert.equal(f.fallback.calls.prompt,1);
  assert.equal(f.dispatches(),3);
  assert.deepEqual(f.launches,['primary-v1','fallback-v1']);
  assert.equal(result.route_escalation.primary_failure_code,'acp_structured_output_invalid');
  assert.deepEqual(validateAcpRouteEscalation(result.route_escalation),result.route_escalation);
  assert.equal(result.content,'{"ok":true}');
  assert.deepEqual(f.events.map(e=>[e.stage,e.state]),[
    ['primary','prepared'],['primary','failed_before_effect'],['fallback','prepared'],['fallback','result_received']]);
});

test('invalid structured output cannot escalate without proven network isolation or with staged writes', async () => {
  for (const options of [{networkDisabled:false},{write:true},
    {cleanup:{sessionCancellationConfirmed:null,processTreeTerminationConfirmed:false}}]) {
    const f=structuredFallbackFixture(options);
    await assert.rejects(f.run());
    assert.deepEqual(f.launches,['primary-v1']);
    assert.equal(f.fallback.calls.prompt,0);
    assert.equal(f.events.some(e=>e.stage==='fallback'),false);
    assert.equal(f.events.at(-1).state,'unknown');
  }
});

test('structured fallback cannot renew an exhausted dispatch budget', async () => {
  const f=structuredFallbackFixture({dispatchLimit:2});
  await assert.rejects(f.run());
  assert.equal(f.primary.calls.prompt,2);
  assert.equal(f.fallback.calls.prompt,0);
  assert.equal(f.dispatches(),3);
});

test('ACP adapter escalates once only after a verified no-effect prelaunch failure', async () => {
  const launches=[], events=[];
  const agent=fixtureAgent();
  const executor=createAcpDagExecutor({...dependencies(agent),runtimeId:'primary-v1',
    resolveWorkspace:()=>process.cwd(),
    routeDecisionSha256:'f'.repeat(64),
    resolveRuntimeId:({task})=>task.attempt===2?'fallback-v1':'primary-v1',
    resolveRuntime:async id=>({...depsProfile(),id,agentWorkspace:'/workspace'}),
    verifyRuntime:async runtime=>{
      if(runtime.id==='primary-v1') throw Object.assign(new Error('runtime fingerprint unavailable'),
        {code:'acp_runtime_unverified',effects:'none',retryAllowed:false});
      return {...runtime,verified:true};
    },
    createStagedFilesystem:async()=>({readTextFile:async()=>'',writeTextFile:async()=>true,listChanges:()=>[],discard:async()=>true}),
    startIsolatedProcess:async options=>{launches.push(options.runtime.id);return agent;}});
  const result=await executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'worker',prompt:'Execute',
    claimDispatch:async()=>true, recordRouteAttempt:async event=>events.push(event)},
    job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'},signal:new AbortController().signal});
  assert.deepEqual(launches,['fallback-v1']);
  assert.deepEqual(result.route_escalation,{primary_profile_id:'primary-v1',primary_failure_code:'acp_runtime_unverified',
    prior_effect_outcome:'failed_before_effect',fallback_profile_id:'fallback-v1',fallback_attempt_id:'attempt-1:fallback',
    route_decision_sha256:'f'.repeat(64)});
  assert.equal(result.model,'fallback-v1');
  assert.equal(result.correlation.attemptId,'attempt-1:fallback');
  assert.deepEqual(events.map(event=>[event.stage,event.state,event.attempt_id]),[
    ['primary','prepared','attempt-1'],['primary','failed_before_effect','attempt-1'],
    ['fallback','prepared','attempt-1:fallback'],['fallback','result_received','attempt-1:fallback']]);
});

test('ACP adapter records route transitions before dispatch and stops if fallback evidence is not durable', async () => {
  const launches=[], events=[];
  const agent=fixtureAgent();
  const executor=createAcpDagExecutor({...dependencies(agent),runtimeId:'primary-v1',resolveWorkspace:()=>process.cwd(),
    routeDecisionSha256:'f'.repeat(64),resolveRuntimeId:({task})=>task.attempt===2?'fallback-v1':'primary-v1',
    resolveRuntime:async id=>({...depsProfile(),id,agentWorkspace:'/workspace'}),
    verifyRuntime:async runtime=>{if(runtime.id==='primary-v1') throw Object.assign(new Error('profile check failed'),
      {code:'acp_runtime_unverified',effects:'none',retryAllowed:false});return {...runtime,verified:true};},
    createStagedFilesystem:async()=>({readTextFile:async()=>'',writeTextFile:async()=>true,listChanges:()=>[],discard:async()=>true}),
    startIsolatedProcess:async options=>{launches.push(options.runtime.id);return agent;}});
  await assert.rejects(executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'worker',prompt:'Execute',
    claimDispatch:async()=>true, recordRouteAttempt:async event=>{events.push(event);if(event.stage==='fallback'&&event.state==='prepared') throw new Error('checkpoint unavailable');}},
    job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'},signal:new AbortController().signal}),
    error=>error.code==='acp_route_persistence_failed');
  assert.deepEqual(launches,[],'fallback process is not launched until its evidence is durably admitted');
  assert.deepEqual(events.map(event=>[event.stage,event.state]),[
    ['primary','prepared'],['primary','failed_before_effect'],['fallback','prepared']]);
});

test('fallback cannot renew the original task deadline', async () => {
  let clock = Date.now();
  const launches = [];
  const agent = fixtureAgent();
  const executor = createAcpDagExecutor({...dependencies(agent), runtimeId:'primary-v1',
    resolveWorkspace:()=>process.cwd(), budgetMs:1000, deadlineMs:1000, now:()=>clock,
    routeDecisionSha256:'f'.repeat(64), resolveRuntimeId:({task})=>task.attempt===2?'fallback-v1':'primary-v1',
    resolveRuntime:async id=>({...depsProfile(),id,agentWorkspace:'/workspace'}),
    verifyRuntime:async runtime=>{
      if (runtime.id==='primary-v1') {
        clock += 1100;
        throw Object.assign(new Error('unavailable'), {code:'acp_runtime_unverified',effects:'none',retryAllowed:false});
      }
      return {...runtime,verified:true};
    },
    createStagedFilesystem:async()=>({readTextFile:async()=>'',writeTextFile:async()=>true,listChanges:()=>[],discard:async()=>true}),
    startIsolatedProcess:async options=>{launches.push(options.runtime.id);return agent;}});
  await assert.rejects(executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'worker',prompt:'Execute',claimDispatch:async()=>true,recordRouteAttempt:async()=>{}},
    job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'},signal:new AbortController().signal}));
  assert.deepEqual(launches, []);
});

test('ACP adapter never escalates after launch or an uncertain agent result', async () => {
  const uncertain=fixtureAgent({failPrompt:Object.assign(new Error('timed out'),{code:'ETIMEDOUT'})});
  const selectedAttempts=[];
  const executor=createAcpDagExecutor({...dependencies(uncertain),runtimeId:'primary-v1',resolveWorkspace:()=>process.cwd(),
    routeDecisionSha256:'e'.repeat(64),
    resolveRuntimeId:({task})=>{selectedAttempts.push(task.attempt);return task.attempt===2?'fallback-v1':'primary-v1';},
    resolveRuntime:async id=>({...depsProfile(),id}),
    createStagedFilesystem:async()=>({readTextFile:async()=>'',writeTextFile:async()=>true,listChanges:()=>[],discard:async()=>true})});
  await assert.rejects(executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'worker',prompt:'Execute',claimDispatch:async()=>true,recordRouteAttempt:async()=>{}},
    job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'},signal:new AbortController().signal}),
    error=>error.code==='provider_effect_unknown');
  assert.deepEqual(selectedAttempts,[1]);
  assert.equal(uncertain.calls.prompt,1);
});

test('ACP-A01 requires reservation and recorder before any launch', async () => {
  for (const overrides of [{claimDispatch:undefined},{recordRouteAttempt:undefined}]) {
    const f=structuredFallbackFixture();
    await assert.rejects(f.run(overrides),e=>e.code==='acp_route_persistence_required');
    assert.deepEqual(f.launches,[]);
    assert.equal(f.dispatches(),0);
  }
});

test('ACP-A01 rejected or denied reservations cannot dispatch or escalate', async () => {
  for (const claimDispatch of [async()=>false,async()=>undefined,async()=>{
    throw Object.assign(new Error('storage failed'),{verifiedPrelaunch:true,effects:'none',code:'acp_runtime_unavailable'});
  }]) {
    const f=structuredFallbackFixture();
    await assert.rejects(f.run({claimDispatch}));
    assert.equal(f.primary.calls.prompt,0);
    assert.equal(f.fallback.calls.prompt,0);
    assert.equal(f.events.some(e=>e.stage==='fallback'),false);
  }
});

test('ACP-A01 failed fallback reservation cannot send a fallback prompt', async () => {
  const f=structuredFallbackFixture();
  let count=0;
  await assert.rejects(f.run({claimDispatch:async()=>++count<=2}));
  assert.equal(f.primary.calls.prompt,2);
  assert.equal(f.fallback.calls.prompt,0);
  assert.equal(count,3);
});

test('ACP-A02 checkpoint failure after a valid result cannot authorize fallback', async () => {
  const launches=[], events=[];
  const valid=fixtureAgent({text:'{"ok":true}'});
  const executor=createAcpDagExecutor({...dependencies(valid),runtimeId:'primary-v1',
    resolveWorkspace:()=>process.cwd(),routeDecisionSha256:'f'.repeat(64),
    resolveRuntimeId:({task})=>task.attempt===2?'fallback-v1':'primary-v1',
    resolveRuntime:async id=>({...depsProfile(),id,agentWorkspace:'/workspace'}),
    startIsolatedProcess:async options=>{launches.push(options.runtime.id);return valid;}});
  await assert.rejects(executor({task:{id:'task-1',attempt:1,attempt_id:'attempt-1',role:'reviewer',prompt:'Review',
    output_schema:{type:'object',properties:{ok:{type:'boolean'}},required:['ok']},claimDispatch:async()=>true,
    recordRouteAttempt:async event=>{events.push(event.state);if(event.state==='result_received') throw Object.assign(
      new Error('checkpoint failed'),{verifiedPrelaunch:true,verifiedNoEffect:true,effects:'none',code:'acp_runtime_unavailable'});}},
    job:{id:'job-1',project_id:'project-1',mission_id:'mission-1'}}),e=>e.code==='provider_effect_unknown' && /checkpoint/.test(e.message));
  assert.deepEqual(launches,['primary-v1']);
  assert.deepEqual(events,['prepared','result_received']);
  assert.equal(valid.calls.prompt,1);
});


test('managed executor rejects coercible fingerprints at construction', () => {
  const config={...dependencies(fixtureAgent()),runtimeId:'primary-v1',resolveWorkspace:()=>process.cwd()};
  for (const routeDecisionSha256 of [['a'.repeat(64)], null, {}, 123, 'A'.repeat(64)]) {
    assert.throws(()=>createAcpDagExecutor({...config,routeDecisionSha256}), TypeError);
  }
  assert.throws(()=>createAcpDagExecutor({...config,resolveRuntimeId:()=> 'primary-v1'}),TypeError);
  assert.equal(typeof createAcpDagExecutor({...config,resolveRuntimeId:()=> 'primary-v1',singleRouteOnly:true}),'function');
  assert.equal(typeof createAcpDagExecutor(config),'function');
  assert.equal(typeof createAcpDagExecutor({...config,routeDecisionSha256:'a'.repeat(64)}),'function');
});

test('ACP lifecycle aborts pending work and handles already aborted signals', async () => {
  const controller = new AbortController();
  const pending = raceAbort(new Promise(()=>{}), controller.signal);
  controller.abort();
  await assert.rejects(pending,e=>e.code==='ABORT_ERR');
  await assert.rejects(raceAbort(Promise.resolve('late'),controller.signal),e=>e.code==='ABORT_ERR');
});

test('ACP lifecycle propagates work rejection and clears abort listeners after settlement', async () => {
  const controller = new AbortController();
  assert.equal(await raceAbort(Promise.resolve('done'),controller.signal),'done');
  const failure = new Error('work failed');
  await assert.rejects(raceAbort(Promise.reject(failure),controller.signal),e=>e===failure);
  controller.abort();
});

test('ACP lifecycle requires confirmed process cleanup and bounds stalled cleanup', async () => {
  const confirmed = {processTreeTerminationConfirmed:true};
  assert.deepEqual(await closeAgent({close:async()=>confirmed}),confirmed);
  await assert.rejects(closeAgent(null),e=>e.code==='acp_cleanup_unconfirmed');
  await assert.rejects(closeAgent({close:async()=>({processTreeTerminationConfirmed:false})}),e=>e.code==='acp_cleanup_unconfirmed');
  await assert.rejects(closeAgent({close:async()=>{throw new Error('close failed');}}),/close failed/);
  await assert.rejects(withTimeout(new Promise(()=>{}),10),e=>e.code==='acp_cleanup_timeout');
});
