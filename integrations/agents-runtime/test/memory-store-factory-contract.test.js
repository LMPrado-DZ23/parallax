import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createMemoryStore} from '../src/memory-store-factory.js';

test('memory store selection rejects unknown types and missing read-only databases', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'memory-factory-contract-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const cfg = {stateDir:root};
  await assert.rejects(createMemoryStore({...cfg, memoryStore:'unknown'}), /must be filesystem or sqlite-wal/);
  await assert.rejects(createMemoryStore({...cfg, memoryStore:'sqlite-wal'}, {readOnly:true}), /regular database file/);
  await fs.writeFile(path.join(root, 'memory.sqlite'), 'not a database');
  await assert.rejects(createMemoryStore(cfg), /SQLite database exists/);
  const directory = path.join(root, 'directory');
  await fs.mkdir(directory);
  await fs.mkdir(path.join(directory, 'memory.sqlite'));
  await assert.rejects(createMemoryStore({stateDir:directory, memoryStore:'sqlite-wal'}, {readOnly:true}), /regular database file/);
});
