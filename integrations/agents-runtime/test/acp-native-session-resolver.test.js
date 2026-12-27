import test from 'node:test';
import assert from 'node:assert/strict';
import {createAcpNativeSessionResolver} from '../src/acp-native-session-resolver.js';
import {NativeSessionHandles, createScopedNativeSession, loadScopedNativeSession} from '../src/native-session-handles.js';

const projectId = 'parallax-project';
const context = {job:{project_id:projectId}, task:{id:'execute'}, runtimeId:'runtime'};

test('requires an explicit synchronous trusted host binding and bounded lifetime', () => {
  assert.throws(() => createAcpNativeSessionResolver({projectId, getHostBinding:() => null, ttlMs:0}));
  const resolver = createAcpNativeSessionResolver({projectId, ttlMs:1000, getHostBinding:async () => ({})});
  assert.throws(() => resolver(context), {code:'acp_native_scope_invalid'});
  assert.throws(() => resolver({...context, job:{project_id:'other'}}), {code:'acp_project_scope_denied'});
});

test('host can decline continuity and missing identity is never inferred from task input', () => {
  const resolver = createAcpNativeSessionResolver({projectId, ttlMs:1000, getHostBinding:() => undefined});
  assert.equal(resolver({...context, task:{id:'execute', principal:'untrusted'}}), undefined);
  const invalid = createAcpNativeSessionResolver({projectId, ttlMs:1000, getHostBinding:() => ({project:projectId})});
  assert.throws(() => invalid(context), {code:'acp_native_scope_invalid'});
});

test('explicit host receipt can resume in the same vault and cannot cross account scope', async () => {
  const vault = new NativeSessionHandles();
  let handle;
  let account = 'account-a';
  const resolver = createAcpNativeSessionResolver({projectId, vault, ttlMs:10000, getHostBinding:() => ({
    project:projectId, principal:'principal', account, host:'desktop-host', handle,
    onContinuity:receipt => { handle = receipt.handle; }
  })});
  const calls = [];
  const agent = {session:{agentCapabilities:{loadSession:true}}, newSession:async () => 'private-id',
    loadSession:async id => calls.push(id)};
  const scope = {project:projectId, principal:'principal', account, host:'desktop-host', runtime:'runtime-binding'};
  const first = resolver(context);
  const receipt = await createScopedNativeSession({agent, vault:first.vault, scope, ttlMs:first.ttlMs});
  first.onContinuity(receipt);
  const resumed = resolver(context);
  await loadScopedNativeSession({agent, vault:resumed.vault, scope, handle:resumed.handle});
  assert.deepEqual(calls, ['private-id']);
  account = 'account-b';
  const denied = resolver(context);
  await assert.rejects(loadScopedNativeSession({agent, vault:denied.vault, scope:{...scope, account}, handle:denied.handle}));
  assert.deepEqual(calls, ['private-id']);
});
