import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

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
