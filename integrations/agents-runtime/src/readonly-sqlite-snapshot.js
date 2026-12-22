import crypto from 'node:crypto';
import {createReadStream} from 'node:fs';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const COMPANIONS = ['-wal', '-shm', '-journal'];

async function digest(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const sameIdentity = (left, right) => left.dev === right.dev && left.ino === right.ino;

export function removeReadOnlySQLiteSnapshot(snapshot) {
  const current = fsSync.lstatSync(snapshot.directory);
  if (!snapshot.directoryIdentity || !current.isDirectory() || current.isSymbolicLink() ||
    !sameIdentity(current, snapshot.directoryIdentity) ||
    (typeof process.getuid === 'function' && current.uid !== process.getuid()) ||
    (process.platform !== 'win32' && (current.mode & 0o077) !== 0)) {
    throw new Error('Read-only SQLite snapshot directory identity changed; refusing recursive cleanup');
  }
  fsSync.rmSync(snapshot.directory, {recursive: true, force: true});
}

async function sourceInventory(databaseFile, sourceDirectory, expectedDirectoryIdentity) {
  const canonicalDirectory = await fs.realpath(sourceDirectory);
  const directoryStat = await fs.stat(canonicalDirectory);
  if (canonicalDirectory !== sourceDirectory || !sameIdentity(directoryStat, expectedDirectoryIdentity)) {
    throw new Error('SQLite source state directory changed while preparing a read-only snapshot');
  }
  const inventory = [];
  for (const file of [databaseFile, ...COMPANIONS.map(suffix => `${databaseFile}${suffix}`)]) {
    let stat;
    try { stat = await fs.lstat(file); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('SQLite read-only snapshot source contains a non-regular file');
    inventory.push({file, digest: await digest(file)});
  }
  if (!inventory.length || inventory[0].file !== databaseFile) throw new Error('SQLite read-only snapshot requires an existing database file');
  return inventory;
}

/** Copy a stable SQLite database/WAL set into process-owned scratch space without opening the source DB. */
export async function createReadOnlySQLiteSnapshot(databaseFile, {attempts = 3, tempRoot = os.tmpdir()} = {}) {
  const requestedSource = path.resolve(databaseFile);
  const sourceDirectory = await fs.realpath(path.dirname(requestedSource));
  const sourceDirectoryIdentity = await fs.stat(sourceDirectory);
  const source = path.join(sourceDirectory, path.basename(requestedSource));
  const scratchRoot = await fs.realpath(tempRoot);
  const scratchRelative = path.relative(sourceDirectory, scratchRoot);
  if (!scratchRelative || (scratchRelative !== '..' && !scratchRelative.startsWith(`..${path.sep}`) && !path.isAbsolute(scratchRelative))) {
    throw new Error('SQLite read-only snapshot scratch space must be outside the source state directory');
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    const directory = await fs.mkdtemp(path.join(scratchRoot, 'dz23-readonly-sqlite-'));
    let directoryIdentity;
    try {
      const created = await fs.lstat(directory);
      directoryIdentity = {dev: created.dev, ino: created.ino, uid: created.uid};
      await fs.chmod(directory, 0o700);
      const directoryStat = await fs.lstat(directory);
      if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || !sameIdentity(directoryStat, directoryIdentity) ||
        (typeof process.getuid === 'function' && directoryStat.uid !== process.getuid()) ||
        (process.platform !== 'win32' && (directoryStat.mode & 0o077) !== 0)) {
        throw new Error('SQLite read-only snapshot directory is not private to the current process owner');
      }
      const before = await sourceInventory(source, sourceDirectory, sourceDirectoryIdentity);
      for (const item of before) await fs.copyFile(item.file, path.join(directory, path.basename(item.file)));
      const copied = await Promise.all(before.map(async item => ({file: item.file, digest: await digest(path.join(directory, path.basename(item.file)))})));
      const after = await sourceInventory(source, sourceDirectory, sourceDirectoryIdentity);
      if (JSON.stringify(before) === JSON.stringify(after) && JSON.stringify(before) === JSON.stringify(copied)) {
        return {directory, databaseFile: path.join(directory, path.basename(source)), directoryIdentity: {dev: directoryStat.dev, ino: directoryStat.ino, uid: directoryStat.uid}};
      }
    } catch (error) {
      if (directoryIdentity) removeReadOnlySQLiteSnapshot({directory, directoryIdentity});
      if (attempt === attempts - 1) throw error;
      continue;
    }
    removeReadOnlySQLiteSnapshot({directory, directoryIdentity});
  }
  throw new Error('SQLite state changed while preparing a read-only snapshot; retry after writers stop');
}
