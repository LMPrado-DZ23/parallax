import test from 'node:test';
import assert from 'node:assert/strict';
import {NativeSessionHandles, createScopedNativeSession, loadScopedNativeSession} from '../src/native-session-handles.js';

const scope = {principal:'user', account:'account', project:'project', host:'host', runtime:'runtime'};

test('native session handles enforce scope, expiration and revocation', () => {
  let now = 100;
  const vault = new NativeSessionHandles({clock: () => now});
  const handle = vault.issue({scope, sessionId:'opaque-agent-id', supportsLoad:true, ttlMs:50});
  assert.notEqual(handle, 'opaque-agent-id');
  assert.equal(vault.resolve(handle, scope), 'opaque-agent-id');
  for (const key of Object.keys(scope)) assert.throws(() => vault.resolve(handle, {...scope, [key]:'other'}));
  vault.revoke(handle, scope);
  assert.throws(() => vault.resolve(handle, scope));
  const expiring = vault.issue({scope, sessionId:'other-id', supportsLoad:true, ttlMs:50});
  now = 150;
  assert.throws(() => vault.resolve(expiring, scope));
});

test('native session handles reject unsupported hosts and bound capacity', () => {
  const vault = new NativeSessionHandles({limit:1});
  assert.throws(() => vault.issue({scope, sessionId:'id', supportsLoad:false, ttlMs:10}));
  assert.throws(() => vault.issue({scope:{...scope, account:''}, sessionId:'id', supportsLoad:true, ttlMs:10}));
  vault.issue({scope, sessionId:'id', supportsLoad:true, ttlMs:10000});
  assert.throws(() => vault.issue({scope, sessionId:'id2', supportsLoad:true, ttlMs:10000}), /capacity/);
});

test('host adapter keeps native IDs private and rejects mismatched scope before loading', async () => {
  const calls = [];
  const agent = {session:{agentCapabilities:{loadSession:true}},
    newSession:async () => 'native-private-id', loadSession:async id => { calls.push(id); }};
  const vault = new NativeSessionHandles();
  const result = await createScopedNativeSession({agent, vault, scope, cwd:'/workspace', ttlMs:10000});
  assert.equal(result.continuity, 'NATIVE_HANDLE');
  assert.ok(!JSON.stringify(result).includes('native-private-id'));
  await assert.rejects(loadScopedNativeSession({agent, vault, scope:{...scope, project:'other'}, handle:result.handle}));
  assert.deepEqual(calls, []);
  await loadScopedNativeSession({agent, vault, scope, handle:result.handle, cwd:'/workspace'});
  assert.deepEqual(calls, ['native-private-id']);
  assert.deepEqual(await createScopedNativeSession({agent:{session:{agentCapabilities:{}}}, vault, scope}), {continuity:'HANDOFF_CONTEXT_ONLY'});
});

test('invalid lifetime cannot create a native session', async () => {
  let created = 0;
  const agent = {session:{agentCapabilities:{loadSession:true}}, newSession:async () => { created++; return 'id'; }};
  await assert.rejects(createScopedNativeSession({agent, vault:new NativeSessionHandles(), scope, cwd:'/workspace', ttlMs:0}));
  assert.equal(created, 0);
});
