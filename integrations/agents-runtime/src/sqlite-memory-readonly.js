import {removeReadOnlySQLiteSnapshot} from './readonly-sqlite-snapshot.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Probe filesystem case sensitivity, failing closed when the probe is unavailable. */
export function probeCaseInsensitive(dir) {
  const name = `.dz23-case-probe-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const file = path.join(dir, name);
  try {
    fs.writeFileSync(file, '');
    return fs.existsSync(path.join(dir, name.toUpperCase()));
  } catch {
    return true;
  } finally {
    try { fs.rmSync(file, {force: true}); } catch { /* do not mask database startup */ }
  }
}

/** Validate a read-only SQLite snapshot before exposing it through the memory store. */
export function initializeReadOnlySQLiteMemory(db, schemaVersion) {
  const version = db.prepare('PRAGMA user_version').get()?.user_version;
  if (version !== schemaVersion) throw new Error(`Read-only SQLite memory requires schema ${schemaVersion}; found ${version}. Open it writable to migrate before retrying.`);
  const quickCheck = db.prepare('PRAGMA quick_check').all();
  if (quickCheck.length !== 1 || quickCheck[0].quick_check !== 'ok') throw new Error('Read-only SQLite snapshot failed quick_check');
  const requiredTables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name));
  for (const table of ['projects', 'missions', 'events']) {
    if (!requiredTables.has(table)) throw new Error(`Read-only SQLite schema is missing required table: ${table}`);
  }
}

/** Remove the verified scratch snapshot after closing its SQLite handle. */
export function cleanupReadOnlySQLiteSnapshot(memory) {
  if (!memory.readOnlySnapshotDirectory) return;
  removeReadOnlySQLiteSnapshot({directory: memory.readOnlySnapshotDirectory, directoryIdentity: memory.readOnlySnapshotIdentity});
  memory.readOnlySnapshotDirectory = null;
  memory.readOnlySnapshotIdentity = null;
}
