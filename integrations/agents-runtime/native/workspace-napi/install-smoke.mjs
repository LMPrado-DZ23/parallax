import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';

if (process.platform !== 'win32') throw new Error('Native addon install smoke requires Windows');
const addonPath = process.argv[2];
if (!path.isAbsolute(addonPath)) throw new Error('Absolute native addon path required');

const addonModule = new Module(addonPath);
process.dlopen(addonModule, addonPath);
const {WorkspaceRoot} = addonModule.exports;
if (typeof WorkspaceRoot !== 'function') throw new Error('WorkspaceRoot export is missing');

const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-native-install-'));
const root = path.join(parent, 'project');
const moved = `${parent}-moved`;
const destination = path.join(root, 'prebuilds', 'win32-x64', 'dz23_workspace_napi.node');
const external = path.join(parent, 'external.node');
let handle;
try {
  fs.mkdirSync(root);
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.writeFileSync(external, 'old addon bytes');
  fs.linkSync(external, destination);
  const identity = fs.statSync(root, {bigint: true});
  handle = new WorkspaceRoot(root, String(identity.dev), String(identity.ino));

  assert.throws(() => fs.renameSync(parent, moved), 'open root ancestry must not be movable while authorized');
  handle.installNativeAddon('prebuilds/win32-x64/dz23_workspace_napi.node', Buffer.from('new addon bytes'));
  assert.equal(fs.readFileSync(destination, 'utf8'), 'new addon bytes');
  assert.equal(fs.readFileSync(external, 'utf8'), 'old addon bytes', 'atomic replacement must preserve the other hard link');
  assert.throws(() => handle.installNativeAddon('../external.node', Buffer.from('outside')), /parent traversal denied/);
  assert.equal(fs.readFileSync(external, 'utf8'), 'old addon bytes');
  const blocked = path.join(root, 'prebuilds', 'win32-x64', 'blocked.node');
  fs.mkdirSync(blocked);
  assert.throws(() => handle.installNativeAddon('prebuilds/win32-x64/blocked.node', Buffer.from('must not publish')));
  assert.equal(fs.statSync(blocked).isDirectory(), true);
  assert.equal(fs.readdirSync(path.dirname(blocked)).some(name => name.startsWith('.parallax-addon-')), false, 'failed publish must clean only its temporary file');
} finally {
  handle?.close();
  fs.rmSync(parent, {recursive: true, force: true});
  fs.rmSync(moved, {recursive: true, force: true});
}
console.log('NATIVE_ADDON_INSTALL_SMOKE=PASS');
