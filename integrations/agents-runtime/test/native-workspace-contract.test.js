import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {nativeWorkspaceEnabled, resolveNativeWorkspaceAddonPath, resolveNativeWorkspace, openNativeWorkspace, closeNativeWorkspace, nativeEntries} from '../src/native-workspace.js';

test('native backend selection and explicit addon paths fail closed', () => {
  const backend = process.env.DZ23_WORKSPACE_BACKEND;
  const addon = process.env.DZ23_WORKSPACE_NATIVE_ADDON;
  try {
    delete process.env.DZ23_WORKSPACE_BACKEND;
    assert.equal(nativeWorkspaceEnabled(), false);
    process.env.DZ23_WORKSPACE_BACKEND = 'js';
    assert.equal(nativeWorkspaceEnabled(), false);
    process.env.DZ23_WORKSPACE_BACKEND = 'native';
    assert.equal(nativeWorkspaceEnabled(), true);
    process.env.DZ23_WORKSPACE_BACKEND = 'other';
    assert.throws(nativeWorkspaceEnabled, {code:'workspace_backend_unavailable'});
    process.env.DZ23_WORKSPACE_NATIVE_ADDON = 'relative.node';
    assert.equal(resolveNativeWorkspaceAddonPath(), null);
    assert.throws(() => openNativeWorkspace('unused', {}), {code:'workspace_backend_unavailable'});
    process.env.DZ23_WORKSPACE_NATIVE_ADDON = path.resolve('nonexistent-addon.node');
    assert.equal(resolveNativeWorkspaceAddonPath(), path.resolve('nonexistent-addon.node'));
    assert.throws(() => openNativeWorkspace('unused', {}), {code:'workspace_backend_unavailable'});
  } finally {
    if (backend === undefined) delete process.env.DZ23_WORKSPACE_BACKEND; else process.env.DZ23_WORKSPACE_BACKEND = backend;
    if (addon === undefined) delete process.env.DZ23_WORKSPACE_NATIVE_ADDON; else process.env.DZ23_WORKSPACE_NATIVE_ADDON = addon;
  }
});

test('native workspace resolution enforces configured roots and relative paths', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-contract-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const inside = path.join(root, 'inside');
  await fs.mkdir(inside);
  const cfg = {workspaceRoots:[root]};
  const result = await resolveNativeWorkspace(cfg, inside, 'file.txt');
  assert.equal(result.nativePath, path.join('inside', 'file.txt'));
  assert.equal(result.root, await fs.realpath(root));
  await assert.rejects(resolveNativeWorkspace(cfg, inside, '../escape'), {code:'workspace_denied'});
  await assert.rejects(resolveNativeWorkspace(cfg, inside, path.resolve(root)), {code:'workspace_denied'});
  await assert.rejects(resolveNativeWorkspace({}, inside), {code:'workspace_denied'});
  await assert.rejects(resolveNativeWorkspace({workspaceRoots:[inside]}, root), {code:'workspace_denied'});
  await assert.rejects(resolveNativeWorkspace({workspaceRoots:[path.join(root, 'missing')]}, inside), {code:'workspace_denied'});
});

test('native entries filter protected names and close handles only when supported', () => {
  let closed = false;
  const handle = {list: (relative, limit) => {
    assert.equal(relative, '.'); assert.equal(limit, 3);
    return [{name:'.env', kind:'file'}, {name:'src', kind:'directory'}, {name:'a', kind:'file'}];
  }, close: () => { closed = true; }};
  assert.deepEqual(nativeEntries(handle, '', 3, name => name === '.env'), [
    {name:'src', type:'directory', nativeKind:'directory'}, {name:'a', type:'file', nativeKind:'file'}]);
  closeNativeWorkspace(null);
  closeNativeWorkspace(handle);
  assert.equal(closed, true);
});

test('native addon rejects incompatible ABI and failed secure opens', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-abi-'));
  const previous = process.env.DZ23_WORKSPACE_NATIVE_ADDON;
  t.after(async () => {
    if (previous === undefined) delete process.env.DZ23_WORKSPACE_NATIVE_ADDON;
    else process.env.DZ23_WORKSPACE_NATIVE_ADDON = previous;
    await fs.rm(root, {recursive:true, force:true});
  });
  const addon = path.join(root, 'fixture.cjs');
  await fs.writeFile(addon, 'module.exports = {WorkspaceRoot: class {}, workspaceAbiVersion: () => 1}');
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = addon;
  assert.throws(() => openNativeWorkspace(root, {device:'1', inode:'1'}), /incompatible interface/);
  const throwing = path.join(root, 'throwing.cjs');
  await fs.writeFile(throwing, 'module.exports = {WorkspaceRoot: class { constructor() { throw Error() } }, workspaceAbiVersion: () => 2}');
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = throwing;
  assert.throws(() => openNativeWorkspace(root, {device:'1', inode:'1'}), {code:'workspace_denied'});
});
