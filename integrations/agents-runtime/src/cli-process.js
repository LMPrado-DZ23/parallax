import {spawn} from 'node:child_process';
import {resolveNativeWorkspaceAddonPath} from './native-workspace.js';

const windowsCliSpawners = new Map();

async function windowsCliSpawner(maxStdoutBytes) {
  const addonPath = resolveNativeWorkspaceAddonPath();
  if (!addonPath) throw new Error('process_containment_unavailable');
  const cacheKey = `${addonPath}\0${maxStdoutBytes}`;
  let pending = windowsCliSpawners.get(cacheKey);
  if (!pending) {
    pending = import('./windows-job-process.js').then(({createWindowsJobProcessSpawnerFromAddonPath}) =>
      createWindowsJobProcessSpawnerFromAddonPath({
        maxStdoutBytes: Math.min(256 * 1024 * 1024, Math.max(8 * 1024 * 1024, maxStdoutBytes * 2)),
        maxStderrBytes: 4 * 1024 * 1024, startTimeoutMs: 5000
      }, addonPath));
    windowsCliSpawners.set(cacheKey, pending);
    pending.catch(() => windowsCliSpawners.delete(cacheKey));
  }
  return pending;
}

export async function cliProcessContainmentAvailable() {
  if (process.platform !== 'win32') return true;
  try { await windowsCliSpawner(4 * 1024 * 1024); return true; }
  catch { return false; }
}

export async function spawnCliProcess(command, args, options, maxStdoutBytes) {
  if (process.platform !== 'win32') return {child: spawn(command, args, options)};
  let spawner;
  try { spawner = await windowsCliSpawner(maxStdoutBytes); }
  catch { return {error: 'process_containment_unavailable'}; }
  try { return {child: spawner(command, args, options)}; }
  catch { return {error: 'spawn_failed'}; }
}
