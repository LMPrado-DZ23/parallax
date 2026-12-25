import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {killProcessTree} from '../src/process-tree.js';

test('Windows cleanup requires confirmed Job Object termination', async () => {
  assert.equal(await killProcessTree(null), true);
  assert.equal(await killProcessTree({}, {platform:'win32'}), false);
  assert.equal(await killProcessTree({cancelStartupAndWait:async()=>({confirmed:true,activeProcesses:0})}, {platform:'win32'}), true);
  assert.equal(await killProcessTree({cancelStartupAndWait:async()=>{throw Error('failed')}}, {platform:'win32'}), false);
  assert.equal(await killProcessTree({pid:123,terminateJobAndWait:async()=>({confirmed:true,activeProcesses:0})}, {platform:'win32'}), true);
  assert.equal(await killProcessTree({pid:123,terminateJobAndWait:async()=>({confirmed:true,activeProcesses:1})}, {platform:'win32'}), false);
  assert.equal(await killProcessTree({pid:123,terminateJobAndWait:async()=>{throw Error('failed')}}, {platform:'win32'}), false);
});

test('root termination alone cannot prove Windows descendant cleanup', async () => {
  const child = new EventEmitter();
  Object.assign(child, {pid:123, exitCode:null, kill:()=>{queueMicrotask(()=>child.emit('exit')); return true}});
  assert.equal(await killProcessTree(child, {platform:'win32',timeoutMs:1000}), false);
  const failed = Object.assign(new EventEmitter(), {pid:123, kill:()=>false});
  assert.equal(await killProcessTree(failed, {platform:'win32'}), false);
  assert.equal(await killProcessTree({pid:123,exitCode:0}, {platform:'win32'}), false);
});
