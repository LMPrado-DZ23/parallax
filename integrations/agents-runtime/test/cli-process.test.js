import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnCli} from '../src/cli-providers.js';
import {cliProcessContainmentAvailable} from '../src/cli-process.js';

const nativeProcessContainmentMissing = process.platform === 'win32' && !(await cliProcessContainmentAvailable());

function closeAfterKill(child) {
  return new Promise(resolve => {
    if (typeof child.cancelStartupAndWait === 'function' && !child.pid) {
      void child.cancelStartupAndWait(5000).then(result => resolve(result?.confirmed === true && result.activeProcesses === 0), () => resolve(false));
      return;
    }
    if (typeof child.terminateJobAndWait === 'function') {
      void child.terminateJobAndWait(5000).then(result => resolve(result?.confirmed === true && result.activeProcesses === 0), () => resolve(false));
      return;
    }
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('close', resolve);
    child.kill('SIGKILL');
  });
}

test('account CLI stdout is capped before retaining an oversized stream chunk', {skip: nativeProcessContainmentMissing ? 'Windows Job Object addon is unavailable' : false}, async () => {
  const out = await spawnCli(process.execPath, ['-e', 'process.stdout.write("x".repeat(200_000))'], {
    timeoutMs: 5000,
    maxStdoutBytes: 1024,
    terminateTree: async child => { await closeAfterKill(child); return true; }
  });
  assert.equal(out.outputLimitExceeded, true);
  assert.ok(Buffer.byteLength(out.stdout) <= 1024);
  assert.equal(out.cleanupConfirmed, true);
});

test('account CLI cancellation awaits the injected process-tree cleanup result', {skip: nativeProcessContainmentMissing ? 'Windows Job Object addon is unavailable' : false}, async () => {
  const controller = new AbortController();
  let cleanupFinished = false;
  const outPromise = spawnCli(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    timeoutMs: 5000,
    signal: controller.signal,
    terminateTree: async child => {
      await closeAfterKill(child);
      cleanupFinished = true;
      return true;
    }
  });
  setTimeout(() => controller.abort(), 50);
  const out = await outPromise;
  assert.equal(out.terminationReason, 'cancelled');
  assert.equal(out.cleanupConfirmed, true);
  assert.equal(cleanupFinished, true);
});

test('account CLI reports when process-tree cleanup cannot be confirmed', {skip: nativeProcessContainmentMissing ? 'Windows Job Object addon is unavailable' : false}, async () => {
  const controller = new AbortController();
  const outPromise = spawnCli(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    timeoutMs: 5000,
    signal: controller.signal,
    terminateTree: async child => { await closeAfterKill(child); return false; }
  });
  setTimeout(() => controller.abort(), 50);
  const out = await outPromise;
  assert.equal(out.cleanupConfirmed, false);
  assert.equal(out.cleanupUnconfirmed, true);
});

test('Windows CLI launch fails closed when the native Job Object addon cannot load', async t => {
  if (process.platform !== 'win32') return t.skip('Windows process containment is platform-specific');
  const previous = process.env.DZ23_WORKSPACE_NATIVE_ADDON;
  process.env.DZ23_WORKSPACE_NATIVE_ADDON = `${process.env.TEMP || process.env.TMP || 'C:\\Windows\\Temp'}\\missing-dz23-addon-${process.pid}.node`;
  try {
    const out = await spawnCli(process.execPath, ['-e', 'process.exit(0)'], {timeoutMs: 1000});
    assert.equal(out.spawnError, 'process_containment_unavailable');
    assert.equal(out.code, null);
  } finally {
    if (previous === undefined) delete process.env.DZ23_WORKSPACE_NATIVE_ADDON;
    else process.env.DZ23_WORKSPACE_NATIVE_ADDON = previous;
  }
});
