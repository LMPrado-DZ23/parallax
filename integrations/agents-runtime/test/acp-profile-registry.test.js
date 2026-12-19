import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createAcpProfileRegistry} from '../src/acp-profile-registry.js';

const profile = () => ({id: 'reviewer-v1', version: '1.0.0', executableSha256: 'b'.repeat(64), dockerSha256: 'c'.repeat(64),
  command: process.platform === 'win32' ? 'C:\\Program Files\\Docker\\docker.exe' : '/usr/bin/docker',
  args: ['--review'], env: {}, isolation: {filesystem: 'read_only', network: 'restricted'}, verified: true,
  image: `registry/reviewer@sha256:${'a'.repeat(64)}`, executable: '/usr/local/bin/agent', agentWorkspace: '/workspace',
  dockerEndpoint: process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'});

test('requires a verifier and returns frozen registry-owned profiles for opaque IDs', async () => {
  assert.throws(() => createAcpProfileRegistry({profiles: [profile()]}), /verifyProfile/);
  const supplied = profile();
  const registry = createAcpProfileRegistry({profiles: [supplied], verifyProfile: async p => p.image === supplied.image});
  supplied.args.push('--renderer-injected');
  const result = await registry.resolve('reviewer-v1');
  assert.deepEqual(result.args, ['--review']);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.args));
  await assert.rejects(registry.resolve({...profile(), args: ['changed']}), {code: 'acp_profile_id_invalid'});
});

test('fails closed on unknown IDs, false/throwing verifiers, and does not trust verified flags', async () => {
  for (const verifyProfile of [async () => false, async () => { throw Error('bad signature'); }]) {
    const registry = createAcpProfileRegistry({profiles: [profile()], verifyProfile});
    await assert.rejects(registry.resolve('reviewer-v1'), {code: 'acp_profile_unverified'});
  }
  const registry = createAcpProfileRegistry({profiles: [profile()], verifyProfile: async () => true});
  await assert.rejects(registry.resolve('missing'), {code: 'acp_profile_not_found'});
  await assert.rejects(registry.resolve('../reviewer-v1'), {code: 'acp_profile_id_invalid'});
});

test('preserves unconfirmed verifier cleanup as an explicit non-retryable error', async () => {
  const registry = createAcpProfileRegistry({profiles:[profile()], verifyProfile:async () => {
    throw Object.assign(new Error('container cleanup uncertain'), {code:'docker_acp_profile_cleanup_unconfirmed', effects:'unknown'});
  }});
  await assert.rejects(registry.resolve('reviewer-v1'), {code:'docker_acp_profile_cleanup_unconfirmed', effects:'unknown'});
});

test('rejects mutable image tags, non-empty environment, auth material, and duplicate IDs', () => {
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), image: 'registry/reviewer:latest'}], verifyProfile: async () => true}), {code: 'acp_profile_invalid'});
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), env: {PATH: '/tmp'}}], verifyProfile: async () => true}), {code: 'acp_profile_invalid'});
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), apiKey: 'secret'}], verifyProfile: async () => true}), {code: 'acp_profile_auth_forbidden'});
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), args: ['--api-key=abc']}], verifyProfile: async () => true}), {code: 'acp_profile_auth_forbidden'});
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), args: ['Bearer abc.def']}], verifyProfile: async () => true}), {code: 'acp_profile_auth_forbidden'});
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), extra: true}], verifyProfile: async () => true}), {code: 'acp_profile_invalid'});
  assert.throws(() => createAcpProfileRegistry({profiles: [profile(), profile()], verifyProfile: async () => true}), {code: 'acp_profile_duplicate'});
});

test('rejects accessor properties without invoking them', () => {
  let getterCalls = 0;
  const unsafe = profile();
  Object.defineProperty(unsafe, 'image', {enumerable: true, get() { getterCalls++; return profile().image; }});
  assert.throws(() => createAcpProfileRegistry({profiles: [unsafe], verifyProfile: async () => true}), /accessors/);
  assert.equal(getterCalls, 0);
});

test('rejects sparse arrays and arrays with extra keys', () => {
  const sparse = new Array(1);
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), args: sparse}], verifyProfile: async () => true}), /dense data arrays/);
  const extra = ['--review'];
  extra.injected = 'Bearer abc';
  assert.throws(() => createAcpProfileRegistry({profiles: [{...profile(), args: extra}], verifyProfile: async () => true}), /extra or symbol/);
});

test('requires the complete Docker adapter profile contract and independent verification', async () => {
  const complete = profile();
  const registry = createAcpProfileRegistry({profiles: [complete], verifyProfile: async p => p.id === 'reviewer-v1'});
  const resolved = await registry.resolve('reviewer-v1');
  assert.deepEqual(resolved, complete);
  assert.ok(Object.isFrozen(resolved.isolation));

  for (const key of ['version', 'executableSha256', 'dockerSha256', 'command', 'isolation', 'verified', 'executable', 'agentWorkspace', 'dockerEndpoint']) {
    const incomplete = profile();
    delete incomplete[key];
    assert.throws(() => createAcpProfileRegistry({profiles: [incomplete], verifyProfile: async () => true}), {code: 'acp_profile_invalid'}, key);
  }
  const unverified = createAcpProfileRegistry({profiles: [{...profile(), verified: true}], verifyProfile: async () => false});
  await assert.rejects(unverified.resolve('reviewer-v1'), {code: 'acp_profile_unverified'});
});

test('accepts platform absolute Docker paths and rejects remote named pipes', () => {
  if (process.platform === 'win32') {
    const windowsProfile = {...profile(), command: 'C:\\Program Files\\Docker\\docker.exe'};
    assert.equal(path.isAbsolute(windowsProfile.command), true);
    assert.doesNotThrow(() => createAcpProfileRegistry({profiles: [windowsProfile], verifyProfile: async () => true}));
  } else {
    assert.equal(path.win32.isAbsolute('C:\\Program Files\\Docker\\docker.exe'), true);
  }
  const remotePipe = {...profile(), dockerEndpoint: 'npipe://remote-host/pipe/docker_engine'};
  assert.throws(() => createAcpProfileRegistry({profiles: [remotePipe], verifyProfile: async () => true}), {code: 'acp_profile_invalid'});
});
