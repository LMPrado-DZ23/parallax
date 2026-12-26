import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {withDirLock} from '../src/locks.js';

async function directory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-lock-owner-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

test('owner publication failure never enters the critical section', async t => {
  const dir = await directory(t);
  const rename = fs.rename.bind(fs);
  t.mock.method(fs, 'rename', async (from, to) => {
    if (path.basename(to) === 'owner.json') throw Object.assign(new Error('injected'), {code: 'EACCES'});
    return rename(from, to);
  });
  let entered = false;
  await assert.rejects(withDirLock(dir, async () => { entered = true; }), {code: 'lock_owner_write_failed'});
  assert.equal(entered, false);
  await assert.rejects(fs.stat(path.join(dir, '.lock')), {code: 'ENOENT'});
});

test('release never deletes a replacement installed between ownership check and rename', async t => {
  const dir = await directory(t);
  const lock = path.join(dir, '.lock');
  const saved = path.join(dir, 'original');
  const rename = fs.rename.bind(fs);
  let replaced = false;
  t.mock.method(fs, 'rename', async (from, to) => {
    if (from === lock && String(to).startsWith(`${lock}.release-`) && !replaced) {
      replaced = true;
      await rename(lock, saved);
      await fs.mkdir(lock);
      await fs.writeFile(path.join(lock, 'owner.json'), JSON.stringify({owner_token: 'foreign', pid: 123}));
    }
    return rename(from, to);
  });
  assert.equal(await withDirLock(dir, async () => 'done'), 'done');
  assert.equal(replaced, true);
  assert.equal(JSON.parse(await fs.readFile(path.join(lock, 'owner.json'), 'utf8')).owner_token, 'foreign');
  assert.equal((await fs.stat(path.join(saved, 'owner.json'))).isFile(), true);
});

test('heartbeat failure rejects the holder result and serializes a competing holder', {timeout: 60000}, async t => {
  const dir = await directory(t);
  const rename = fs.rename.bind(fs);
  let writes = 0;
  let heartbeatFailed;
  const failure = new Promise(resolve => { heartbeatFailed = resolve; });
  t.mock.method(fs, 'rename', async (from, to) => {
    if (path.basename(to) === 'owner.json' && ++writes === 2) {
      heartbeatFailed();
      throw Object.assign(new Error('injected'), {code: 'EACCES'});
    }
    return rename(from, to);
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const first = withDirLock(dir, async () => { entered(); await gate; return 'unsafe'; }, {staleMs: 3000});
  const rejected = assert.rejects(first, {code: 'lock_owner_write_failed'});
  await started;
  let secondEntered = false;
  const second = withDirLock(dir, async () => { secondEntered = true; return 'second'; }, {timeoutMs: 20000, staleMs: 3000});
  try {
    await failure;
    assert.equal(secondEntered, false);
  } finally { release(); }
  await rejected;
  assert.equal(await second, 'second');
});
