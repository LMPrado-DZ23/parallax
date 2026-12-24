import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

if (process.platform !== 'win32') throw new Error('The packaged Windows native addon smoke must run on Windows');

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const nativeRoot = path.join(root, 'integrations', 'agents-runtime', 'native', 'workspace-napi');
const addonPath = path.join(root, 'integrations', 'agents-runtime', 'native', 'prebuilds', 'win32-x64', 'dz23_workspace_napi.node');

let addonStat;
try {
  addonStat = fs.lstatSync(addonPath);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (!addonStat?.isFile() || addonStat.isSymbolicLink()) {
  console.error('NATIVE_RUNTIME_SMOKE=FAIL reason=windows_addon_missing_or_invalid; run npm run build:agents-runtime-native first');
  process.exit(1);
}

for (const script of ['runtime-smoke.mjs', 'process-smoke.mjs', 'install-smoke.mjs']) {
  const result = spawnSync(process.execPath, [path.join(nativeRoot, script), addonPath], {cwd: root, stdio: 'inherit', windowsHide: true});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Node and Electron are distinct Windows host executables. Verify the addon
// in the Electron version actually installed by this project as well.
const require = createRequire(import.meta.url);
const electronPath = require('electron');
const electronSmoke = spawnSync(electronPath, [
  path.join(nativeRoot, 'electron-smoke.cjs'), addonPath,
], {
  cwd: root,
  env: {...process.env, ELECTRON_RUN_AS_NODE: '1'},
  stdio: 'inherit',
  windowsHide: true,
  timeout: 30000,
});
if (electronSmoke.error) throw electronSmoke.error;
if (electronSmoke.status !== 0) {
  console.error(`ELECTRON_NATIVE_SMOKE=FAIL status=${electronSmoke.status} signal=${electronSmoke.signal}`);
  process.exit(1);
}
