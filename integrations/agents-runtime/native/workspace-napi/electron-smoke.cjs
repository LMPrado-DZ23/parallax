const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

assert.ok(process.versions.electron, 'This smoke test must run inside Electron');
assert.ok(path.isAbsolute(process.argv[2]), 'An absolute addon path is required');
const addon = require(process.argv[2]);
assert.equal(addon.workspaceAbiVersion(), 2);
assert.equal(addon.agentProcessAbiVersion(), 2);
assert.equal(typeof addon.WorkspaceRoot?.prototype?.installNativeAddon, 'function');
assert.equal(typeof addon.WindowsJobProcess?.start, 'function');
const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'parallax-electron-native-'));
const root = path.join(parent, 'workspace');
let workspace;
try {
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'inside.txt'), 'electron-workspace-marker');
  const identity = fs.statSync(root, {bigint: true});
  workspace = new addon.WorkspaceRoot(root, String(identity.dev), String(identity.ino));
  assert.equal(workspace.read('inside.txt', 64).toString(), 'electron-workspace-marker');
  assert.ok(workspace.list('', 8).some(entry => entry.name === 'inside.txt'));
  assert.throws(() => workspace.read('../outside.txt', 64), /parent traversal denied/);
  fs.mkdirSync(path.join(root, 'nested'));
  workspace.installNativeAddon('nested/addon.node', Buffer.from('electron-native-install-marker'));
  assert.equal(fs.readFileSync(path.join(root, 'nested', 'addon.node'), 'utf8'), 'electron-native-install-marker');
} finally {
  workspace?.close();
  fs.rmSync(parent, {recursive: true, force: true});
}
console.log(`ELECTRON_NATIVE_SMOKE=PASS electron=${process.versions.electron} napi=${process.versions.napi}`);
