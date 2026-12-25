import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {atomicWrite, atomicJson} from './fsutil.js';

// Called under the admission lock. The database marker is committed with the
// imported rows, so recovery can distinguish a committed import from a crash.
export async function recoverImportPolicy(memory, directory) {
  const journal = path.join(directory, 'sqlite-import-policy.json');
  let entry;
  try { entry = JSON.parse(await fs.readFile(journal, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!entry || typeof entry.id !== 'string' || entry.database !== path.resolve(memory.file) || !('previous' in entry) || !('next' in entry)) throw new Error('SQLite import policy journal belongs to another database or is invalid');
  const hasTable = memory.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='import_policy_commits'").get();
  const committed = hasTable && memory.db.prepare('SELECT 1 FROM import_policy_commits WHERE id = ?').get(entry.id);
  const policy = path.join(directory, 'policy.json');
  if (committed) await atomicJson(policy, entry.next);
  else if (entry.previous === null) await fs.rm(policy, {force:true});
  else await atomicWrite(policy, Buffer.from(entry.previous, 'base64'));
  await fs.rm(journal);
  if (committed) memory.db.prepare('DELETE FROM import_policy_commits WHERE id = ?').run(entry.id);
}

export async function beginImportPolicy(memory, directory, next) {
  const policy = path.join(directory, 'policy.json');
  const previous = await fs.readFile(policy).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  const id = randomUUID();
  await atomicJson(path.join(directory, 'sqlite-import-policy.json'), {id, database:path.resolve(memory.file), previous:previous?.toString('base64') ?? null, next});
  return id;
}

export function markImportPolicyCommitted(db, id) {
  if (!id) return;
  db.exec('CREATE TABLE IF NOT EXISTS import_policy_commits (id TEXT PRIMARY KEY) STRICT');
  db.prepare('INSERT INTO import_policy_commits(id) VALUES (?)').run(id);
}
