import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {ProjectMemory} from '../src/memory.js';
import {runCli} from '../src/cli.js';
import {sha256Hex} from '../src/auth.js';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'parallax-cli-backup-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const state = path.join(root, 'state');
  const backup = path.join(root, 'backups');
  await fs.mkdir(backup);
  const output = {stdout: '', stderr: ''};
  const io = {stdout: {write: value => { output.stdout += value; }}, stderr: {write: value => { output.stderr += value; }},
    stdin: Readable.from([]), env: {DZ23_STATE_DIR: state}};
  return {root, state, backup, output, io};
}

test('CLI backup and restore publish a verified snapshot into a new state directory', async t => {
  const f = await fixture(t);
  const original = new ProjectMemory(f.state);
  await original.recordCheckpoint('project-a', 'mission-a', {goal: 'keep this checkpoint'});

  assert.equal(await runCli(['memory', 'backup', '--directory', f.backup, '--json'], f.io), 0);
  const report = JSON.parse(f.output.stdout);
  assert.equal(report.created, true);
  const snapshotPath = report.path;
  if (process.platform !== 'win32') assert.equal((await fs.stat(snapshotPath)).mode & 0o077, 0, 'backup file permissions are private');

  f.output.stdout = '';
  const destination = path.join(f.root, 'restored-state');
  assert.equal(await runCli(['memory', 'restore', '--input', snapshotPath, '--destination', destination, '--yes', '--json'], f.io), 0);
  assert.equal(JSON.parse(f.output.stdout).restored, true);
  assert.equal((await new ProjectMemory(destination).getMission('project-a', 'mission-a')).goal, 'keep this checkpoint');
  assert.equal((await new ProjectMemory(f.state).getMission('project-a', 'mission-a')).goal, 'keep this checkpoint', 'active state remains intact');
});

test('CLI backup and restore reject paths that can overwrite or expose active state', async t => {
  const f = await fixture(t);
  await fs.mkdir(f.state);
  const inside = path.join(f.state, 'nested-backups');
  await fs.mkdir(inside);
  assert.equal(await runCli(['memory', 'backup', '--directory', inside, '--json'], f.io), 2);
  assert.match(JSON.parse(f.output.stdout).error.message, /outside the active state directory/);

  const input = path.join(f.backup, 'snapshot.json');
  await fs.writeFile(input, '{"fixture":true}');
  f.output.stdout = '';
  assert.equal(await runCli(['memory', 'restore', '--input', input, '--destination', f.state, '--yes', '--json'], f.io), 2);
  assert.match(JSON.parse(f.output.stdout).error.message, /outside the active state directory/);
  f.output.stdout = '';
  assert.equal(await runCli(['memory', 'restore', '--input', input, '--destination', path.join(f.root, 'not-created'), '--json'], f.io), 2);
  assert.match(JSON.parse(f.output.stdout).error.message, /confirm with --yes/);
});

test('token hash requires safe stdin input and emits only the SHA-256 digest', async t => {
  const f = await fixture(t);
  f.io.stdin = {isTTY: true, async *[Symbol.asyncIterator]() { yield 'ignored'; }};
  assert.equal(await runCli(['token', 'hash', '--json'], f.io), 2);
  assert.match(JSON.parse(f.output.stdout).error.message, /pipe the token through stdin/);

  f.output.stdout = '';
  const token = 'cli-test-token-value-that-is-long-enough-2026';
  f.io.stdin = Readable.from([`${token}\n`]);
  assert.equal(await runCli(['token', 'hash', '--json'], f.io), 0);
  assert.deepEqual(JSON.parse(f.output.stdout), {sha256: sha256Hex(token)});
  assert.equal(f.output.stdout.includes(token), false);
});
