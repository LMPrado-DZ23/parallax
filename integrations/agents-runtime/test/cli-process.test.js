import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnCli} from '../src/cli-providers.js';

function closeAfterKill(child) {
  return new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('close', resolve);
    child.kill('SIGKILL');
  });
}

test('account CLI stdout is capped before retaining an oversized stream chunk', async () => {
  const out = await spawnCli(process.execPath, ['-e', 'process.stdout.write("x".repeat(200_000))'], {
    timeoutMs: 5000,
    maxStdoutBytes: 1024,
    terminateTree: async child => { await closeAfterKill(child); return true; }
  });
  assert.equal(out.outputLimitExceeded, true);
  assert.ok(Buffer.byteLength(out.stdout) <= 1024);
  assert.equal(out.cleanupConfirmed, true);
});

test('account CLI cancellation awaits the injected process-tree cleanup result', async () => {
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

test('account CLI reports when process-tree cleanup cannot be confirmed', async () => {
  const controller = new AbortController();
  const outPromise = spawnCli(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    timeoutMs: 5000,
    signal: controller.signal,
    terminateTree: async child => { await closeAfterKill(child); return false; }
  });
  setTimeout(() => controller.abort(), 50);
  const out = await outPromise;
  assert.equal(out.cleanupConfirmed, false);
  assert.equal(out.cleanupUnconfirmed, undefined);
});
