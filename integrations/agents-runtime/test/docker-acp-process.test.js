import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createDockerAcpDagExecutor, createDockerAcpProcessAdapter} from '../src/docker-acp-process.js';
import {CLI_ADAPTER_ATTESTATION} from '../src/acp-profile-registry.js';

const workspace = process.platform === 'win32' ? 'C:\\work\\repo' : '/work/repo';
const localEndpoint = process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock';
let dockerFixtureDir;
const profile = {
  id: 'docker-fixture', version: '1.0.0', executableSha256: 'a'.repeat(64),
  dockerSha256: '', command: '',
  args: ['--stdio'], env: {}, isolation: {filesystem: 'read_only', network: 'restricted'}, verified: true,
  image: `registry.invalid/reviewer@sha256:${'b'.repeat(64)}`, executable: '/usr/bin/agent', agentWorkspace: '/workspace', dockerEndpoint: localEndpoint
};

before(async () => {
  dockerFixtureDir = await mkdtemp(path.join(tmpdir(), 'dz23-docker-acp-'));
  const dockerFixture = Buffer.from('approved docker client fixture');
  profile.command = path.join(dockerFixtureDir, process.platform === 'win32' ? 'docker.exe' : 'docker');
  profile.dockerSha256 = createHash('sha256').update(dockerFixture).digest('hex');
  await writeFile(profile.command, dockerFixture, {flag: 'wx'});
});

after(async () => { if (dockerFixtureDir) await rm(dockerFixtureDir, {recursive: true, force: true}); });

function harness({removeError, startError, contextEndpoint = localEndpoint, changedEndpoint} = {}) {
  const calls = [];
  let options;
  const resolveContext = async (_profile, env, timeoutMs, expected) => {
    calls.push({type: 'context', env, timeoutMs, expected});
    return {name: 'desktop-local', endpoint: expected && changedEndpoint ? changedEndpoint : contextEndpoint};
  };
  const remove = async (name, opts) => {
    calls.push({type: 'remove', name, opts});
    if (removeError) throw removeError;
  };
  const startAcpProcess = async opts => {
    calls.push({type: 'start'});
    options = opts;
    if (startError) throw startError;
    return {close: async () => {
      const confirmed = await opts.beforeTerminate({timeoutMs: 500});
      if (!confirmed) throw Object.assign(new Error('cleanup unconfirmed'), {code: 'acp_process_cleanup_unconfirmed'});
      return {processTreeTerminationConfirmed: true};
    }};
  };
  const adapter = createDockerAcpProcessAdapter({profile, workspace, hostPlatform: process.platform === 'win32' ? 'win32' : 'linux',
    resolveContext, remove, startAcpProcess});
  return {adapter, calls, get options() { return options; }};
}

test('uses a verified digest-pinned no-network container and never mounts host workspace', async () => {
  const h = harness();
  const writeTextFile = async () => true;
  const agent = await h.adapter({readTextFile: async () => 'brokered', writeTextFile});
  assert.equal(h.options.command, profile.command);
  assert.equal(Object.keys(h.options.env).some(key => /^(?:PATH|DOCKER_HOST|.*(?:API_KEY|TOKEN|SECRET|PASSWORD))$/i.test(key)), false);
  assert.equal(Object.keys(h.options.env).every(key => /^(?:SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR)$/i.test(key)), true);
  assert.equal(h.options.readTextFile instanceof Function, true);
  assert.equal(h.options.writeTextFile, writeTextFile);
  assert.equal(h.options.args.includes('--network'), true);
  assert.equal(h.options.args[h.options.args.indexOf('--network') + 1], 'none');
  assert.equal(h.options.args.includes('--mount'), false);
  assert.equal(h.options.args.some(value => value.includes(workspace)), false);
  assert.equal(h.options.args[h.options.args.indexOf('--entrypoint') + 1], profile.executable);
  assert.equal(h.options.args[h.options.args.indexOf('--entrypoint') + 2], profile.image);
  assert.match(h.options.args[h.options.args.indexOf('--name') + 1], /^dz23-acp-[a-f0-9-]{36}$/);
  assert.deepEqual(h.calls.map(call => call.type), ['context', 'start']);
  assert.deepEqual(await agent.close(), {processTreeTerminationConfirmed: true});
  assert.deepEqual(h.calls.map(call => call.type), ['context', 'start', 'context', 'remove']);
  assert.equal(h.calls.at(-1).opts.timeoutMs, 500);
  assert.equal(h.calls.at(-1).opts.env.DZ23_PROVIDER_GATEWAY_TOKEN, undefined);
});

test('accepts a local image ID while preserving immutable profile snapshot and no-pull policy', async () => {
  const localImage = `sha256:${'c'.repeat(64)}`;
  const localProfile = {...profile, image: localImage};
  const calls = [];
  const adapter = createDockerAcpProcessAdapter({profile: localProfile, workspace,
    hostPlatform: process.platform === 'win32' ? 'win32' : 'linux',
    resolveContext: async () => { calls.push('context'); return {name:'desktop-local', endpoint:localEndpoint}; },
    remove: async () => true,
    startAcpProcess: async options => { calls.push('start'); assert.ok(options.args.includes('--pull=never')); return {close: async () => {
      assert.equal(await options.beforeTerminate({timeoutMs:500}), true);
      return {processTreeTerminationConfirmed:true};
    }}; }});
  const agent = await adapter({readTextFile: async () => 'brokered'});
  const imageIndex = calls.indexOf('start');
  assert.equal(imageIndex, 1);
  await agent.close();
});

test('uses an immutable validated profile snapshot after adapter construction', async () => {
  const original = structuredClone(profile);
  const h = harness();
  try {
    profile.command = path.join(dockerFixtureDir, 'attacker-controlled-docker');
    profile.image = `registry.invalid/attacker@sha256:${'c'.repeat(64)}`;
    profile.executable = '/tmp/attacker';
    profile.args[0] = '--privileged';
    profile.dockerEndpoint = process.platform === 'win32' ? 'npipe:////./pipe/attacker' : 'unix:///run/attacker.sock';

    const agent = await h.adapter({readTextFile: async () => 'brokered'});
    assert.equal(h.options.command, original.command);
    assert.equal(h.options.args[h.options.args.indexOf('--entrypoint') + 1], original.executable);
    const entrypoint = h.options.args.indexOf('--entrypoint');
    assert.equal(h.options.args[entrypoint + 1], original.executable);
    assert.equal(h.options.args[entrypoint + 2], original.image);
    assert.equal(h.options.args.includes('--privileged'), false);
    await agent.close();
    const cleanupContext = h.calls.filter(call => call.type === 'context').at(-1);
    assert.equal(cleanupContext.expected.endpoint, original.dockerEndpoint);
  } finally {
    Object.assign(profile, original);
  }
});

test('rejects profile accessors and custom prototypes without executing accessors', () => {
  let getterCalls = 0;
  const withGetter = {...profile};
  Object.defineProperty(withGetter, 'image', {enumerable: true, get() { getterCalls++; return profile.image; }});
  assert.throws(() => createDockerAcpProcessAdapter({profile: withGetter, workspace}), {code: 'docker_acp_profile_untrusted'});
  assert.equal(getterCalls, 0);

  const customPrototype = Object.assign(Object.create({inherited: true}), profile);
  assert.throws(() => createDockerAcpProcessAdapter({profile: customPrototype, workspace}), {code: 'docker_acp_profile_untrusted'});
});

test('rejects incomplete, unverified, unpinned, nonempty-env, or unknown runtime profiles', () => {
  for (const patch of [{command: 'docker'}, {image: 'repo:latest'}, {executable: 'agent'}, {args: '--stdio'},
    {agentWorkspace: '/host'}, {env: {SECRET: 'never-forward'}}, {verified: false}, {executableSha256: 'broken'}, {dockerSha256: 'broken'},
    {dockerEndpoint: 'tcp://remote.example:2376'},
    {mount: workspace}, {dockerPath: profile.command}]) {
    assert.throws(() => createDockerAcpProcessAdapter({profile: {...profile, ...patch}, workspace,
      resolveContext: async () => ({name: 'local', endpoint: localEndpoint}), remove: async () => {}, startAcpProcess: async () => ({})}),
    error => error.code === 'docker_acp_profile_untrusted');
  }
});

test('preserves a valid declared CLI binding and rejects malformed or unsupported bindings', () => {
  const cliAdapter = {catalogId:'codex-cli', version:'0.99.0', binaryPath:'/usr/local/bin/codex', binarySha256:'d'.repeat(64), attestation:CLI_ADAPTER_ATTESTATION};
  assert.doesNotThrow(() => createDockerAcpProcessAdapter({profile:{...profile, executable:cliAdapter.binaryPath,
    executableSha256:cliAdapter.binarySha256, cliAdapter}, workspace}));
  assert.throws(() => createDockerAcpProcessAdapter({profile:{...profile, cliAdapter}, workspace}), {code:'docker_acp_profile_untrusted'});
  for (const invalid of [
    {...cliAdapter, catalogId:'github-cli'},
    {...cliAdapter, catalogId:'not-in-catalog'},
    {...cliAdapter, version:'Bearer token.value'},
    {...cliAdapter, attestation:'vendor-authenticated'},
    {...cliAdapter, unexpected:true},
  ]) {
    assert.throws(() => createDockerAcpProcessAdapter({profile:{...profile, cliAdapter:invalid}, workspace}),
      {code:'docker_acp_profile_untrusted'});
  }
});

test('requires the broker callback before any daemon or process operation', async () => {
  const h = harness();
  await assert.rejects(h.adapter(), error => error.code === 'docker_acp_broker_unavailable');
  assert.deepEqual(h.calls, []);
});

test('verifies Docker client bytes before inspecting context or launching; changed bytes fail closed', async () => {
  const tampered = path.join(dockerFixtureDir, process.platform === 'win32' ? 'docker-tampered.exe' : 'docker-tampered');
  await writeFile(tampered, 'different docker binary', {flag: 'wx'});
  const calls = [];
  const adapter = createDockerAcpProcessAdapter({profile: {...profile, command: tampered}, workspace,
    resolveContext: async () => { calls.push('context'); return {name: 'local', endpoint: localEndpoint}; },
    remove: async () => {}, startAcpProcess: async () => { calls.push('start'); return {}; }});
  await assert.rejects(adapter({readTextFile: async () => ''}), error => error.code === 'docker_acp_client_identity_mismatch');
  assert.deepEqual(calls, []);
});

test('context discovery receives only Docker config and OS path variables; execution does not', async () => {
  const h = harness();
  const agent = await h.adapter({readTextFile: async () => ''});
  const contextCall = h.calls.find(call => call.type === 'context');
  assert.equal(Object.keys(contextCall.env).some(key => /^(?:DOCKER_CONFIG|DOCKER_CONTEXT|USERPROFILE|HOME|APPDATA|LOCALAPPDATA)$/i.test(key)), true);
  assert.equal(Object.keys(h.options.env).some(key => /^(?:DOCKER_CONFIG|DOCKER_CONTEXT|USERPROFILE|HOME|APPDATA|LOCALAPPDATA)$/i.test(key)), false);
  await agent.close();
});

test('refuses a remote or changing Docker context before claiming cleanup', async () => {
  const remote = harness({contextEndpoint: 'ssh://remote.invalid'});
  await assert.rejects(remote.adapter({readTextFile: async () => ''}), error => error.code === 'docker_acp_context_unverified');
  assert.equal(remote.calls.some(call => call.type === 'start'), false);

  const changed = harness({changedEndpoint: 'unix:///run/other-docker.sock'});
  const agent = await changed.adapter({readTextFile: async () => ''});
  await assert.rejects(agent.close(), error => error.code === 'acp_process_cleanup_unconfirmed');
  assert.equal(changed.calls.some(call => call.type === 'remove'), false);
});

test('refuses a different but local Docker daemon than the profile pins', async () => {
  const alternate = process.platform === 'win32' ? 'npipe:////./pipe/other_docker_engine' : 'unix:///run/alternate-docker.sock';
  const h = harness({contextEndpoint: alternate});
  await assert.rejects(h.adapter({readTextFile: async () => ''}), error => error.code === 'docker_acp_context_unverified');
  assert.equal(h.calls.some(call => call.type === 'start'), false);
});

test('cleanup uncertainty is propagated; successful removal is idempotently confirmed', async () => {
  const failing = harness({removeError: new Error('daemon or removal status unknown')});
  const failedAgent = await failing.adapter({readTextFile: async () => ''});
  await assert.rejects(failedAgent.close(), error => error.code === 'acp_process_cleanup_unconfirmed');

  const h = harness();
  const agent = await h.adapter({readTextFile: async () => ''});
  await agent.close();
  assert.equal(await h.options.beforeTerminate({timeoutMs: 500}), true);
  assert.equal(h.calls.filter(call => call.type === 'remove').length, 1);
});

test('containment rejection before spawn preserves the reason without claiming an uncertain cleanup', async () => {
  const h = harness({startError: Object.assign(new Error('native containment unavailable'), {code: 'acp_process_containment_unavailable'})});
  await assert.rejects(h.adapter({readTextFile: async () => ''}), error => error.code === 'acp_process_containment_unavailable');
  assert.deepEqual(h.calls.map(call => call.type), ['context', 'start']);
});

test('startup failure reports unknown effects when container cleanup cannot be confirmed', async () => {
  const h = harness({startError: Object.assign(new Error('start failed'), {code: 'acp_process_spawn_failed'}),
    removeError: new Error('daemon unavailable')});
  await assert.rejects(h.adapter({readTextFile: async () => ''}), error =>
    error.code === 'docker_acp_cleanup_unconfirmed' && error.effects === 'unknown' && error.cause?.code === 'acp_process_spawn_failed');
});

test('pre-cancelled launch does not inspect Docker or spawn a process', async () => {
  const h = harness();
  const controller = new AbortController(); controller.abort();
  await assert.rejects(h.adapter({readTextFile: async () => '', signal: controller.signal}), {code: 'ABORT_ERR'});
  assert.deepEqual(h.calls, []);
});

test('composes an admitted DZ23 DAG ACP task through Docker profile and broker contracts', async () => {
  const calls = {};
  const session = new EventEmitter();
  session.agentCapabilities = {};
  const agent = {
    session,
    async initialize() {},
    async newSession(options) { calls.sessionCwd = options.cwd; },
    async prompt() {
      session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'independent review'}});
      return {stopReason: 'end_turn'};
    },
    async close() {
      calls.cleanupConfirmed = await calls.processOptions.beforeTerminate({timeoutMs: 500});
      return {sessionCancellationConfirmed: null, processTreeTerminationConfirmed: calls.cleanupConfirmed};
    }
  };
  const executor = createDockerAcpDagExecutor({cfg: {}, runtimeId: profile.id, resolveWorkspace: () => workspace,
    resolveRuntime: async () => profile, verifyRuntime: async runtime => ({...runtime, verified: true}),
    createReader: async () => async request => { calls.brokerPath = request.path; return 'masked source'; },
    startAcpProcess: async options => { calls.processOptions = options; return agent; },
    resolveContext: async () => ({name: 'local-engine', endpoint: localEndpoint}),
    remove: async () => { calls.removed = true; }, budgetMs: 1000, deadlineMs: 1000});
  const result = await executor({task: {claimDispatch:async()=>true, recordRouteAttempt:async()=>{}, id: 'task-1', attempt_id: 'attempt-1', role: 'reviewer', prompt: 'Review code.'},
    job: {id: 'job-1', project_id: 'project-1', mission_id: 'mission-1'}, signal: new AbortController().signal});
  assert.equal(result.provider, 'acp');
  assert.equal(result.status, 'completed');
  assert.equal(result.content, 'independent review');
  assert.equal(result.cleanup.confirmed, true);
  assert.equal(calls.sessionCwd, '/workspace');
  assert.equal(calls.removed, true);
  assert.equal(calls.processOptions.args[0], '--host');
  assert.equal(calls.processOptions.args[1], localEndpoint);
});

test('Docker DAG composition resolves a separate approved runtime profile for each ACP task', async () => {
  const profiles = new Map([
    [profile.id, profile],
    ['docker-auditor', {...profile, id: 'docker-auditor', version: '2.0.0', executableSha256: 'c'.repeat(64),
      image: `registry.invalid/auditor@sha256:${'d'.repeat(64)}`}],
  ]);
  const launched = [];
  const executor = createDockerAcpDagExecutor({cfg: {}, runtimeId: profile.id,
    singleRouteOnly:true, resolveRuntimeId: ({task}) => task.role === 'reviewer' ? 'docker-auditor' : profile.id,
    resolveWorkspace: () => workspace, resolveRuntime: async id => profiles.get(id),
    verifyRuntime: async runtime => runtime,
    createReader: async () => async () => 'brokered content',
    startAcpProcess: async options => {
      launched.push(options.args[options.args.indexOf('--entrypoint') + 2]);
      const session = new EventEmitter();
      session.agentCapabilities = {};
      return {session, async initialize() {}, async newSession() {},
        async prompt() {
          session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'profile-specific review'}});
          return {stopReason: 'end_turn'};
        },
        async close() {
          const confirmed = await options.beforeTerminate({timeoutMs: 500});
          return {sessionCancellationConfirmed: null, processTreeTerminationConfirmed: confirmed};
        }};
    },
    resolveContext: async () => ({name: 'local-engine', endpoint: localEndpoint}),
    remove: async () => true, budgetMs: 1000, deadlineMs: 1000});
  const job = {id: 'job-1', project_id: 'project-1', mission_id: 'mission-1'};
  const signal = new AbortController().signal;
  const execution = await executor({task: {claimDispatch:async()=>true, recordRouteAttempt:async()=>{}, id: 'execute', attempt_id: 'attempt-1', role: 'worker', acp_policy: 'READ_ONLY_REVIEW', prompt: 'Execute task.'}, job, signal});
  const review = await executor({task: {claimDispatch:async()=>true, recordRouteAttempt:async()=>{}, id: 'audit', attempt_id: 'attempt-2', role: 'reviewer', prompt: 'Review results.'}, job, signal});
  assert.equal(execution.model, profile.id);
  assert.equal(review.model, 'docker-auditor');
  assert.deepEqual(launched, [profile.image, profiles.get('docker-auditor').image]);
  assert.equal(execution.cleanup.confirmed, true);
  assert.equal(review.cleanup.confirmed, true);
});

test('Docker DAG can attach one authorized CLI task to a per-task isolated egress proxy and confirms teardown', async () => {
  const calls = [];
  const network = `dz23-egress-${'a'.repeat(8)}-${'b'.repeat(4)}-${'c'.repeat(4)}-${'d'.repeat(4)}-${'e'.repeat(12)}`;
  const egress = {network, sidecar:'dz23-egress-proxy-fixture', proxyHost:'dz23-egress-proxy', proxyPort:3128,
    proxyUsername:`dz23_${'u'.repeat(24)}`, proxyPassword:'p'.repeat(48), proxyImageId:`sha256:${'f'.repeat(64)}`,
    agentNetworkArgs:['--network',network], async close(){calls.push('egress-close');return true;}};
  const session = new EventEmitter();
  session.agentCapabilities = {};
  const executor = createDockerAcpDagExecutor({cfg:{},runtimeId:profile.id,resolveWorkspace:()=>workspace,
    resolveRuntime:async()=>profile,verifyRuntime:async runtime=>runtime,
    createEgressNetwork:async options=>{calls.push(['egress-create',options.runtime.id,options.workspace]);return egress;},
    createReader:async() => async()=> 'brokered content',
    startAcpProcess:async options=>{
      calls.push(['agent-start',options.args]);
      return {session,async initialize(){},async newSession(){},async prompt(){
        session.emit('update',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'reviewed'}});
        return {stopReason:'end_turn'};
      },async close(){
        const confirmed=await options.beforeTerminate({timeoutMs:500});
        return {sessionCancellationConfirmed:null,processTreeTerminationConfirmed:confirmed};
      }};
    },
    resolveContext:async()=>({name:'local-engine',endpoint:localEndpoint}),
    remove:async()=>{calls.push('agent-remove');return true;},budgetMs:1000,deadlineMs:1000});
  const result=await executor({task:{claimDispatch:async()=>true, recordRouteAttempt:async()=>{}, id:'review',attempt_id:'attempt-proxy',role:'reviewer',prompt:'Review the task.'},
    job:{id:'job-proxy',project_id:'project-1',mission_id:'mission-proxy'},signal:new AbortController().signal});
  const launch=calls.find(value=>Array.isArray(value)&&value[0]==='agent-start')[1];
  const containerArgs=launch.slice(launch.indexOf('run'));
  assert.equal(result.content,'reviewed');
  assert.equal(result.cleanup.confirmed,true);
  assert.ok(containerArgs.includes(network));
  assert.equal(containerArgs.includes('none'),false);
  assert.ok(containerArgs.includes(`HTTP_PROXY=http://${egress.proxyUsername}:${egress.proxyPassword}@dz23-egress-proxy:3128`));
  assert.ok(calls.indexOf('agent-remove')<calls.indexOf('egress-close'));
  assert.equal(calls.filter(value=>value==='egress-close').length,1);
});

test('composes staged ACP execution through Docker without mounting or writing the host workspace', async () => {
  const calls = {};
  const content = 'const value = 2;\n';
  const staged = {path:'src/feature.js',baseSha256:'a'.repeat(64),stagedSha256:createHash('sha256').update(content).digest('hex'),content};
  const session = new EventEmitter();
  session.agentCapabilities = {};
  const agent = {
    session,
    async initialize() {},
    async newSession() {},
    async prompt() {
      await calls.processOptions.writeTextFile({path:'/workspace/src/feature.js',content});
      session.emit('update', {sessionUpdate:'agent_message_chunk',content:{type:'text',text:'prepared'}});
      return {stopReason:'end_turn'};
    },
    async close() {
      calls.cleanupConfirmed = await calls.processOptions.beforeTerminate({timeoutMs:500});
      return {sessionCancellationConfirmed:null,processTreeTerminationConfirmed:calls.cleanupConfirmed};
    }
  };
  const executor = createDockerAcpDagExecutor({cfg:{},runtimeId:profile.id,resolveWorkspace:()=>workspace,
    resolveRuntime:async()=>({...profile,agentWorkspace:'/workspace'}),verifyRuntime:async runtime=>({...runtime,verified:true}),
    createStagedFilesystem:async()=>({
      readTextFile:async()=> 'original',
      writeTextFile:async request=>{calls.stagedRequest=request;return true;},
      listChanges:()=>[staged],discard:()=>{calls.discarded=true;}
    }),
    startAcpProcess:async options=>{calls.processOptions=options;return agent;},
    resolveContext:async()=>({name:'local-engine',endpoint:localEndpoint}),remove:async()=>{calls.removed=true;},
    budgetMs:1000,deadlineMs:1000});
  const result = await executor({task:{claimDispatch:async()=>true, recordRouteAttempt:async()=>{}, id:'task-stage',attempt_id:'attempt-stage',role:'backend',acp_policy:'STAGED_EXECUTION',prompt:'Prepare an edit.'},
    job:{id:'job-stage',project_id:'project-1',mission_id:'mission-stage'},signal:new AbortController().signal});
  assert.equal(result.policy,'STAGED_EXECUTION');
  assert.deepEqual(result.staged_changes,[staged]);
  assert.equal(calls.stagedRequest.path,path.join(workspace,'src','feature.js'));
  assert.equal(calls.discarded,true);
  assert.equal(calls.removed,true);
  assert.equal(calls.processOptions.args.includes('--mount'),false);
});
