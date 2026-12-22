import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createReadOnlySQLiteSnapshot, removeReadOnlySQLiteSnapshot} from '../src/readonly-sqlite-snapshot.js';
import {cleanupReadOnlySQLiteSnapshot, initializeReadOnlySQLiteMemory, probeCaseInsensitive} from '../src/sqlite-memory-readonly.js';
import {enableWal} from '../src/sqlite-wal.js';

async function tempDirectory(t, prefix = 'dz23-readonly-sqlite-test-') {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(directory, {recursive: true, force: true}));
  return directory;
}

function sqliteDb({version = 8, quickCheck = [{quick_check: 'ok'}], tables = ['projects', 'missions', 'events']} = {}) {
  return {prepare(sql) {
    if (sql === 'PRAGMA user_version') return {get: () => ({user_version: version})};
    if (sql === 'PRAGMA quick_check') return {all: () => quickCheck};
    if (sql === "SELECT name FROM sqlite_schema WHERE type = 'table'") return {all: () => tables.map(name => ({name}))};
    throw new Error(`Unexpected SQL: ${sql}`);
  }};
}

test('case-sensitivity probe reports the filesystem behavior and fails closed when unavailable', async t => {
  const directory = await tempDirectory(t);
  assert.equal(typeof probeCaseInsensitive(directory), 'boolean');
  assert.equal(probeCaseInsensitive(path.join(directory, 'missing')), true);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('read-only SQLite initialization validates version, quick_check and all required tables', () => {
  assert.doesNotThrow(() => initializeReadOnlySQLiteMemory(sqliteDb(), 8));
  assert.throws(() => initializeReadOnlySQLiteMemory(sqliteDb({version: 7}), 8), /requires schema 8/);
  assert.throws(() => initializeReadOnlySQLiteMemory(sqliteDb({quickCheck: []}), 8), /failed quick_check/);
  assert.throws(() => initializeReadOnlySQLiteMemory(sqliteDb({quickCheck: [{quick_check: 'corrupt'}]}), 8), /failed quick_check/);
  for (const missing of ['projects', 'missions', 'events']) {
    assert.throws(() => initializeReadOnlySQLiteMemory(sqliteDb({tables: ['projects', 'missions', 'events'].filter(name => name !== missing)}), 8),
      new RegExp(`missing required table: ${missing}`));
  }
});

test('snapshot copies a stable database and its SQLite companions, then removes only its owned directory', async t => {
  const root = await tempDirectory(t);
  const source = path.join(root, 'source');
  const scratch = path.join(root, 'scratch');
  await fs.mkdir(source);
  await fs.mkdir(scratch);
  const databaseFile = path.join(source, 'memory.sqlite');
  const contents = new Map([
    [databaseFile, 'database-bytes'],
    [`${databaseFile}-wal`, 'wal-bytes'],
    [`${databaseFile}-shm`, 'shm-bytes'],
    [`${databaseFile}-journal`, 'journal-bytes']
  ]);
  for (const [file, value] of contents) await fs.writeFile(file, value);

  const snapshot = await createReadOnlySQLiteSnapshot(databaseFile, {tempRoot: scratch});
  assert.equal(path.dirname(snapshot.databaseFile), snapshot.directory);
  for (const [file, value] of contents) assert.equal(await fs.readFile(path.join(snapshot.directory, path.basename(file)), 'utf8'), value);
  await removeReadOnlySQLiteSnapshot(snapshot);
  await assert.rejects(fs.stat(snapshot.directory), {code: 'ENOENT'});
});

test('snapshot refuses scratch space inside the source and cleans failed copies', async t => {
  const source = await tempDirectory(t);
  const databaseFile = path.join(source, 'memory.sqlite');
  await fs.writeFile(databaseFile, 'database-bytes');
  await assert.rejects(createReadOnlySQLiteSnapshot(databaseFile, {tempRoot: source}), /scratch space must be outside/);

  const emptyDb = path.join(source, 'missing.sqlite');
  await assert.rejects(createReadOnlySQLiteSnapshot(emptyDb, {tempRoot: os.tmpdir(), attempts: 1}), /requires an existing database file/);
});

test('snapshot refuses a non-regular SQLite companion and removes each failed scratch copy', async t => {
  const root = await tempDirectory(t);
  const source = path.join(root, 'source');
  const scratch = path.join(root, 'scratch');
  await fs.mkdir(source);
  await fs.mkdir(scratch);
  const databaseFile = path.join(source, 'memory.sqlite');
  await fs.writeFile(databaseFile, 'database-bytes');
  await fs.mkdir(`${databaseFile}-wal`);

  await assert.rejects(createReadOnlySQLiteSnapshot(databaseFile, {tempRoot: scratch, attempts: 2}), /non-regular file/);
  assert.deepEqual(await fs.readdir(scratch), []);
});

test('snapshot cleanup refuses an identity change and memory cleanup is idempotent when absent', async t => {
  const root = await tempDirectory(t);
  const source = path.join(root, 'source');
  const scratch = path.join(root, 'scratch');
  await fs.mkdir(source);
  await fs.mkdir(scratch);
  const databaseFile = path.join(source, 'memory.sqlite');
  await fs.writeFile(databaseFile, 'database-bytes');
  const snapshot = await createReadOnlySQLiteSnapshot(databaseFile, {tempRoot: scratch});
  assert.throws(() => removeReadOnlySQLiteSnapshot({...snapshot, directoryIdentity: {...snapshot.directoryIdentity, dev: snapshot.directoryIdentity.dev + 1}}),
    /directory identity changed/);
  const memory = {readOnlySnapshotDirectory: null, readOnlySnapshotIdentity: null};
  assert.doesNotThrow(() => cleanupReadOnlySQLiteSnapshot(memory));
  await removeReadOnlySQLiteSnapshot(snapshot);
});

test('memory cleanup removes the snapshot and clears its identity after closing the handle', async t => {
  const root = await tempDirectory(t);
  const source = path.join(root, 'source');
  const scratch = path.join(root, 'scratch');
  await fs.mkdir(source);
  await fs.mkdir(scratch);
  const databaseFile = path.join(source, 'memory.sqlite');
  await fs.writeFile(databaseFile, 'database-bytes');
  const snapshot = await createReadOnlySQLiteSnapshot(databaseFile, {tempRoot: scratch});
  const memory = {readOnlySnapshotDirectory: snapshot.directory, readOnlySnapshotIdentity: snapshot.directoryIdentity};
  cleanupReadOnlySQLiteSnapshot(memory);
  assert.equal(memory.readOnlySnapshotDirectory, null);
  assert.equal(memory.readOnlySnapshotIdentity, null);
  await assert.rejects(fs.stat(snapshot.directory), {code: 'ENOENT'});
});

test('WAL enablement validates bounds and returns early when the database already uses WAL', () => {
  assert.throws(() => enableWal({prepare: () => ({get: () => ({journal_mode: 'wal'})})}, -1), /busy timeout/);
  assert.throws(() => enableWal({prepare: () => ({get: () => ({journal_mode: 'wal'})})}, 60_001), /busy timeout/);
  let statements = 0;
  enableWal({prepare: () => ({get: () => { statements++; return {journal_mode: 'wal'}; }}), exec: () => { throw new Error('must not change an existing WAL database'); }}, 100);
  assert.equal(statements, 1);
});

test('WAL enablement accepts a successful transition and confirms a concurrent transition after SQLITE_BUSY', () => {
  const successful = {prepare: sql => ({get: () => ({journal_mode: sql.endsWith('= WAL') ? 'wal' : 'delete'})}), exec() {}};
  assert.doesNotThrow(() => enableWal(successful, 100));

  let modeCalls = 0;
  const raced = {
    prepare: sql => ({get: () => {
      if (sql.endsWith('= WAL')) throw Object.assign(new Error('busy'), {errcode: 5});
      modeCalls++;
      return {journal_mode: modeCalls === 1 ? 'delete' : 'wal'};
    }}),
    exec() {}
  };
  assert.doesNotThrow(() => enableWal(raced, 100));
  assert.equal(modeCalls, 2);
});

test('WAL enablement rethrows non-lock errors, preserves BUSY at the deadline and rejects an unconfirmed mode', () => {
  const nonBusy = {prepare: sql => ({get: () => {
    if (sql.endsWith('= WAL')) throw new Error('disk I/O');
    return {journal_mode: 'delete'};
  }}), exec() {}};
  assert.throws(() => enableWal(nonBusy, 0), /disk I\/O/);

  const busy = {prepare: sql => ({get: () => {
    if (sql.endsWith('= WAL')) throw Object.assign(new Error('busy'), {errcode: 5});
    return {journal_mode: 'delete'};
  }}), exec() {}};
  assert.throws(() => enableWal(busy, 0), /busy/);

  const refused = {prepare: sql => ({get: () => ({journal_mode: 'delete'})}), exec() {}};
  assert.throws(() => enableWal(refused, 100), /journal_mode=delete/);
});
