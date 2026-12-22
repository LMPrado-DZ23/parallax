import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {runSandboxProcess} from '../src/sandbox-process.js';

function fakeChild(pid) {
  return Object.assign(new EventEmitter(), {pid, exitCode: null, stdout: new PassThrough(), stderr: new PassThrough()});
}

test('sandbox cancellation is confirmed after process tree termination closes the process', async () => {
  const child = fakeChild(123);
  const controller = new AbortController();
  let killed = 0;
  const pending = runSandboxProcess({sandboxCommands: ['npm test'], sandboxMaxOutputChars: 100}, {
    command: 'npm test', work: process.cwd(), home: process.cwd(), timeoutMs: 5000, signal: controller.signal,
    platform: 'linux', spawnProcess: () => child,
    terminateProcessTree: async target => { killed++; target.exitCode = 143; target.emit('close', 143); return true; },
  });
  controller.abort();
  const result = await pending;
  assert.equal(killed, 1);
  assert.equal(result.cancel_requested, true);
  assert.equal(result.cancelled, true);
  assert.equal(result.termination_failed, false);
});

test('sandbox cancellation remains unconfirmed when process tree termination reports failure', async () => {
  const child = fakeChild(124);
  const controller = new AbortController();
  const pending = runSandboxProcess({sandboxCommands: ['npm test']}, {
    command: 'npm test', work: process.cwd(), home: process.cwd(), timeoutMs: 5000, signal: controller.signal,
    platform: 'linux', spawnProcess: () => child,
    terminateProcessTree: async target => { target.exitCode = 143; target.emit('close', 143); return false; },
  });
  controller.abort();
  const result = await pending;
  assert.equal(result.cancel_requested, true);
  assert.equal(result.cancelled, false);
  assert.equal(result.termination_failed, true);
});

test('sandbox does not spawn when cancellation was requested before start', async () => {
  const controller = new AbortController();
  controller.abort();
  let spawned = false;
  const result = await runSandboxProcess({sandboxCommands: ['npm test']}, {
    command: 'npm test', work: process.cwd(), home: process.cwd(), timeoutMs: 5000, signal: controller.signal,
    platform: 'linux', spawnProcess: () => { spawned = true; throw new Error('must not spawn'); },
  });
  assert.equal(spawned, false);
  assert.equal(result.cancelled, true);
});
