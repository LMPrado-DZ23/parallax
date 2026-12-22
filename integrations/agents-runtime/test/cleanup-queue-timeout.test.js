import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {runDockerCleanupControl} from '../src/cleanup-queue.js';

function stalledChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  return child;
}

test('Docker cleanup timeout reports confirmed process-tree termination', async () => {
  const child = stalledChild();
  let killed = 0;
  await assert.rejects(runDockerCleanupControl(['rm', '-f', 'container-a'], {
    env: {}, spawnProcess: () => child, killProcessTree: async observed => { assert.equal(observed, child); killed++; return true; }, timeoutMs: 1
  }), error => error.cleanupFailureKind === 'docker_cleanup_timeout' && error.cleanupOperation === 'rm');
  assert.equal(killed, 1);
});

test('Docker cleanup timeout still rejects when process-tree termination cannot be confirmed', async () => {
  const child = stalledChild();
  await assert.rejects(runDockerCleanupControl(['rm', '-f', 'container-b'], {
    env: {}, spawnProcess: () => child, killProcessTree: async () => { throw new Error('fixture termination failure'); }, timeoutMs: 1
  }), error => error.cleanupFailureKind === 'docker_cleanup_timeout' && error.cleanupOperation === 'rm');
});

test('Docker cleanup annotates asynchronous child spawn errors', async () => {
  const child = stalledChild();
  const pending = runDockerCleanupControl(['rm', '-f', 'container-c'], {
    env: {}, spawnProcess: () => child, killProcessTree: async () => true, timeoutMs: 200
  });
  const rejection = assert.rejects(pending, error => error.cleanupFailureKind === 'docker_cleanup_spawn_failed' && error.cleanupOperation === 'rm');
  child.emit('error', new Error('fixture spawn failure'));
  await rejection;
});
