import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {createDesktopNativeSessionBinding} from '../src/desktop-native-session-binding.js';
import {createAcpNativeSessionResolver} from '../src/acp-native-session-resolver.js';

const projectId = `parallax-${'a'.repeat(32)}`;
const capability = 'e'.repeat(64);
const binding = {version:1, projectId, missionId:'mission-1', principal:'b'.repeat(64),
  account:'c'.repeat(64), host:'d'.repeat(64), capability};
const request = args => ({jsonrpc:'2.0', id:1, method:'tools/call',
  params:{name:'parallax_private_native_session_bind', arguments:args}});
const context = {job:{project_id:projectId, mission_id:'mission-1'}, task:{id:'execute'}, runtimeId:'executor-v1'};

test('binds once over private stdio and limits identity to the exact mission', () => {
  const ipc = createDesktopNativeSessionBinding(projectId, capability);
  const resolve = createAcpNativeSessionResolver({projectId, ...ipc.nativeSessionHost});
  assert.equal(resolve(context), undefined);
  assert.equal(ipc.intercept({method:'tools/list'}), undefined);
  assert.equal(ipc.intercept(request({...binding, projectId:'other'})).response.error.code, -32602);
  assert.equal(ipc.intercept(request({...binding, extra:true})).response.error.code, -32602);
  assert.equal(ipc.intercept(request({...binding, capability:'f'.repeat(64)})).response.error.code, -32602);
  const {capability: _omitted, ...withoutCapability} = binding;
  assert.equal(ipc.intercept(request(withoutCapability)).response.error.code, -32602);
  assert.deepEqual(JSON.parse(ipc.intercept(request(binding)).response.result.content[0].text), {version:1, bound:true});
  assert.equal(ipc.intercept(request(binding)).response.error.code, -32602);
  assert.equal(resolve(context).principal, binding.principal);
  assert.equal(resolve(context).handle, undefined);
  assert.throws(() => resolve({...context, job:{...context.job, mission_id:'another'}}), {code:'acp_project_scope_denied'});
  assert.throws(() => resolve({...context, job:{...context.job, project_id:'another'}}), {code:'acp_project_scope_denied'});
});

test('rejects malformed identities and does not take identity from task input', () => {
  const ipc = createDesktopNativeSessionBinding(projectId, capability);
  for (const args of [null, {...binding, principal:'user'}, {...binding, missionId:'../other'}, {...binding, version:2}]) {
    assert.equal(ipc.intercept(request(args)).response.error.code, -32602);
  }
  assert.equal(ipc.nativeSessionHost.getHostBinding({...context, task:{...context.task, principal:'untrusted'}}), undefined);
  assert.throws(() => createDesktopNativeSessionBinding('other', capability));
  assert.throws(() => createDesktopNativeSessionBinding(projectId));
});

test('bootstraps over a real child stdio connection without launching an agent', {timeout:30000}, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'parallax-native-ipc-'));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const profile = id => ({id, version:'1.0.0', executableSha256:'a'.repeat(64), dockerSha256:'b'.repeat(64),
    command:process.execPath, args:[], env:{}, isolation:{filesystem:'read_only', network:'restricted'},
    verified:true, image:`registry.invalid/${id}@sha256:${'c'.repeat(64)}`, executable:'/usr/local/bin/node',
    agentWorkspace:'/workspace', dockerEndpoint:process.platform === 'win32'
      ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'});
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/i.test(key)));
  Object.assign(env, {DZ23_STATE_DIR:dir, DZ23_WORKSPACE_ROOTS_JSON:JSON.stringify([dir]),
    PARALLAX_NATIVE_BOOTSTRAP_CAPABILITY:capability,
    DZ23_ACP_PROJECT_ID:projectId, DZ23_ACP_PROFILE_CATALOG_JSON:JSON.stringify([profile('executor'), profile('reviewer')]),
    DZ23_ACP_TASK_PROFILES_JSON:JSON.stringify({execute:'executor', review:'reviewer'})});
  const child = spawn(process.execPath, ['--input-type=module', '-e',
    "import {serve} from './src/server.js'; await serve(['--stdio','--no-queue-recovery'])"], {cwd:root, env, stdio:['pipe','pipe','pipe']});
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  const pending = new Map();
  const lines = createInterface({input:child.stdout});
  lines.on('line', line => {
    try { const msg = JSON.parse(line); const waiter = pending.get(msg.id); if (waiter) { pending.delete(msg.id); waiter.resolve(msg); } }
    catch { /* invalid output is surfaced by the request timeout */ }
  });
  child.on('exit', () => { for (const waiter of pending.values()) waiter.reject(new Error(stderr || 'runtime exited')); pending.clear(); });
  const send = (id, method, params) => new Promise((resolve, reject) => {
    pending.set(id, {resolve, reject});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0', id, method, params}) + '\n');
  });
  try {
    const initialized = await send(1, 'initialize', {protocolVersion:'2025-11-25', capabilities:{},
      clientInfo:{name:'local-test', version:'1'}});
    assert.ok(initialized.result, JSON.stringify(initialized));
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const bound = await send(2, 'tools/call', {name:'parallax_private_native_session_bind', arguments:binding});
    assert.deepEqual(JSON.parse(bound.result.content[0].text), {version:1, bound:true});
    const duplicate = await send(3, 'tools/call', {name:'parallax_private_native_session_bind', arguments:binding});
    assert.equal(duplicate.error.code, -32602);
  } finally {
    child.stdin.end();
    child.kill();
    await new Promise(resolve => child.exitCode !== null || child.signalCode !== null ? resolve() : child.once('exit', resolve));
    lines.close();
    await rm(dir, {recursive:true, force:true});
  }
});
