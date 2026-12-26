import path from 'node:path';
import {readJson} from './fsutil.js';

export function readFilesystemProviderStatus(memory) {
  const dir = memory.providersDir();
  return memory.readLocked(dir, () => readJson(path.join(dir, 'status.json'), {schema: 1, providers: {}}, {root: memory.root}));
}

export function updateFilesystemProviderStatus(memory, provider, update) {
  const dir = memory.providersDir();
  return memory.lockAt(dir, async () => {
    const file = path.join(dir, 'status.json');
    const current = await readJson(file, {schema: 1, providers: {}}, {root: memory.root});
    const providers = {...(current.providers || {})};
    const next = update(Object.hasOwn(providers, provider) ? providers[provider] : {});
    Object.defineProperty(providers, provider, {value: next, enumerable: true, writable: true, configurable: true});
    await memory.write(file, {schema: 1, updated_at: new Date().toISOString(), providers});
    return next;
  });
}
