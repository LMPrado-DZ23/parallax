import fs from 'node:fs/promises';
import path from 'node:path';

/** Probe case sensitivity once after the state root exists; read-only stores use the platform default. */
export async function isFilesystemCaseInsensitive(memory) {
  if (memory.caseProbe) return memory.caseProbe;
  if (memory.readOnly) return process.platform === 'win32' || process.platform === 'darwin';
  try { await fs.access(memory.root); } catch { return false; }
  memory.caseProbe = (async () => {
    const name = `.case-probe-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const file = path.join(memory.root, name);
    await fs.writeFile(file, '');
    try {
      await fs.stat(path.join(memory.root, name.toUpperCase()));
      return true;
    } catch {
      return false;
    } finally {
      await fs.rm(file, {force: true});
    }
  })().catch(() => true);
  return memory.caseProbe;
}
