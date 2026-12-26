import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {withDirLock} from '../src/locks.js';

const moduleUrl = new URL('../src/locks.js', import.meta.url).href;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function worker(dir, body) {
  const source = `import {withDirLock} from ${JSON.stringify(moduleUrl)}; ${body}`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source], {env: process.env});
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { errors += chunk; });
  const closed = once(child, 'close').then(([code]) => ({code, errors}));
  return {child, closed, output: () => output};
}

async function waitFor(predicate) {
  const deadline = Date.now() + 60000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('worker observation timed out');
    await delay(20);
  }
}

test('a third process cannot enter while stale recovery has moved the directory', {timeout: 180000}, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-lock-protocol-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const crash = worker(dir, `await withDirLock(${JSON.stringify(dir)}, async () => process.exit(86));`);
  assert.equal((await crash.closed).code, 86);
  await delay(20);
  const rename = fs.rename.bind(fs);
  let moved, resumeMove;
  const moveObserved = new Promise(resolve => { moved = resolve; });
  const resume = new Promise(resolve => { resumeMove = resolve; });
  t.mock.method(fs, 'rename', async (from, to) => {
    const result = await rename(from, to);
    if (from === path.join(dir, '.lock') && String(to).includes('.stale-')) {
      moved();
      await resume;
    }
    return result;
  });
  let entered, finish;
  const holderEntered = new Promise(resolve => { entered = resolve; });
  const holderGate = new Promise(resolve => { finish = resolve; });
  const recovery = withDirLock(dir, async () => { entered(); await holderGate; }, {staleMs: 1, timeoutMs: 60000});
  let third;
  try {
    await Promise.race([moveObserved, recovery.then(() => { throw new Error('recovery ended before stale move'); })]);
    third = worker(dir, `console.log('attempt'); await withDirLock(${JSON.stringify(dir)}, async () => console.log('entered'), {timeoutMs: 60000, staleMs: 1});`);
    await waitFor(() => third.output().includes('attempt'));
    await delay(200);
    assert.equal(third.output().includes('entered'), false, 'guard covers the stale rename window');
    resumeMove();
    await holderEntered;
    await delay(200);
    assert.equal(third.output().includes('entered'), false, 'guard covers the recovered holder');
    finish();
    await recovery;
    const result = await third.closed;
    assert.equal(result.code, 0, result.errors);
    assert.match(third.output(), /entered/);
  } finally {
    resumeMove(); finish();
    await recovery.catch(() => {});
    if (third && third.child.exitCode === null) third.child.kill();
    if (third) await third.closed;
  }
});
