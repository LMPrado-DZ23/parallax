import fs from 'node:fs/promises';
import path from 'node:path';
import {ProjectMemory} from './memory.js';
import {ConfigError} from './errors.js';
import {createReadOnlySQLiteSnapshot} from './readonly-sqlite-snapshot.js';
import {removeReadOnlySQLiteSnapshot} from './readonly-sqlite-snapshot.js';

/** Create the explicitly selected local store; filesystem remains the compatibility default. */
export async function createMemoryStore(cfg, {logger, readOnly = false} = {}) {
  const type = cfg.memoryStore || 'filesystem';
  if (type === 'filesystem') {
    if (readOnly) {
      const root = await fs.lstat(cfg.stateDir).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
      if (root && (!root.isDirectory() || root.isSymbolicLink())) throw new ConfigError('Read-only filesystem memory requires a directory that is not a symbolic link. No data was changed.');
    }
    try {
      const stat = await fs.lstat(path.join(cfg.stateDir, 'memory.sqlite'));
      if (stat.isFile() && !stat.isSymbolicLink()) {
        throw new ConfigError('SQLite database exists in DZ23_STATE_DIR; keep DZ23_MEMORY_STORE=sqlite-wal or choose a different state directory. No data was changed.');
      }
    } catch (error) { if (error instanceof ConfigError || error.code !== 'ENOENT') throw error; }
    return new ProjectMemory(cfg.stateDir, {...cfg, logger, readOnly});
  }
  if (type !== 'sqlite-wal') throw new ConfigError('DZ23_MEMORY_STORE must be filesystem or sqlite-wal');

  if (readOnly) {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 12)) throw new ConfigError('Read-only SQLite memory requires Node.js 22.12 or newer. No data was changed.');
    const root = await fs.lstat(cfg.stateDir).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
    if (!root?.isDirectory() || root.isSymbolicLink()) throw new ConfigError('Read-only SQLite memory requires an existing, non-symlink state directory. No data was changed.');
    const databaseFile = path.join(cfg.stateDir, 'memory.sqlite');
    const stat = await fs.lstat(databaseFile).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
    if (!stat?.isFile() || stat.isSymbolicLink()) throw new ConfigError('Read-only SQLite memory requires an existing, regular database file. No data was changed.');
    const snapshot = await createReadOnlySQLiteSnapshot(databaseFile);
    try {
      const {SQLiteMemory} = await import('./sqlite-memory.js');
      const memory = new SQLiteMemory(snapshot.databaseFile, {...cfg, readOnly: true, readOnlySnapshot: true});
      memory.readOnlySnapshotDirectory = snapshot.directory;
      memory.readOnlySnapshotIdentity = snapshot.directoryIdentity;
      return memory;
    } catch (error) {
      removeReadOnlySQLiteSnapshot(snapshot);
      throw error;
    }
  }

  await fs.mkdir(cfg.stateDir, {recursive: true, mode: 0o700});
  const legacy = new ProjectMemory(cfg.stateDir, {...cfg, logger});
  const snapshot = await legacy.exportSnapshot();
  const legacyMemoryEntries = snapshot.payload.entries.some(entry => entry.path.startsWith('projects/') || entry.path.startsWith('usage/daily/'));
  if (legacyMemoryEntries) {
    throw new ConfigError('SQLite store selection found existing filesystem memory in DZ23_STATE_DIR; keep DZ23_MEMORY_STORE=filesystem or choose a new state directory. No data was migrated or changed.');
  }
  const databaseFile = path.join(cfg.stateDir, 'memory.sqlite');
  try {
    const stat = await fs.lstat(databaseFile);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new ConfigError('SQLite memory path must be a regular file, not a directory or symbolic link.');
  } catch (error) { if (error instanceof ConfigError || error.code !== 'ENOENT') throw error; }
  // Load node:sqlite only when selected so filesystem users on earlier Node 22 minors keep working.
  const {SQLiteMemory} = await import('./sqlite-memory.js');
  const memory = new SQLiteMemory(databaseFile, cfg);
  memory.root = cfg.stateDir;
  return memory;
}
