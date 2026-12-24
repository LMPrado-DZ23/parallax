import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readWorkspace, searchWorkspace} from '../src/workspace.js';
import {resolveNativeWorkspacePackageRoot} from '../src/native-workspace.js';

test('native addon package root resolves in ESM and CommonJS bundle fallback modes', () => {
  const moduleUrl = new URL('../src/native-workspace.js', import.meta.url).href;
  assert.equal(resolveNativeWorkspacePackageRoot({moduleUrl}), path.resolve(path.dirname(fileURLToPath(moduleUrl)), '..'));
  const resourcesPath = path.resolve('Program Files', 'Parallax', 'resources');
  const cwd = path.resolve('work');
  assert.equal(resolveNativeWorkspacePackageRoot({moduleUrl:'', resourcesPath}),
    path.join(resourcesPath, 'app.asar.unpacked', 'integrations', 'agents-runtime'));
  assert.equal(resolveNativeWorkspacePackageRoot({cwd}), path.join(cwd, 'integrations', 'agents-runtime'));
});

function nativeReady(t) {
  if (process.env.DZ23_WORKSPACE_BACKEND !== 'native' || !path.isAbsolute(process.env.DZ23_WORKSPACE_NATIVE_ADDON || '')) {
    t.skip('native workspace addon is not configured for this process');
    return false;
  }
  return true;
}

async function makeWorkspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-native-workspace-lifecycle-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  await fs.writeFile(path.join(root, 'README.md'), 'alpha\nneedle line\nomega\n', 'utf8');
  return root;
}

function config(root) {
  return {workspaceRoots: [root], workspaceMaxEntries: 50, workspaceMaxFileBytes: 4096,
    workspaceMaxFiles: 20, workspaceMaxLineChars: 256};
}

test('native one-shot read releases the pinned root before returning', async t => {
  if (!nativeReady(t)) return;
  const root = await makeWorkspace(t);
  const result = await readWorkspace(config(root), {workspace: root, path: 'README.md'});
  assert.equal(result.content, 'alpha\nneedle line\nomega\n');
  await fs.rm(root, {recursive: true});
});

test('native workspace search releases its root after completing the scan', async t => {
  if (!nativeReady(t)) return;
  const root = await makeWorkspace(t);
  const result = await searchWorkspace(config(root), {workspace: root, query: 'needle'});
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].text, 'needle line');
  await fs.rm(root, {recursive: true});
});
