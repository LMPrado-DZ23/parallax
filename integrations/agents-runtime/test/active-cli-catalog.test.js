import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CLI_DISCOVERY_CATALOG} from '../src/cli-providers.js';

test('retains every active source CLI discovery entry', async () => {
  const source = JSON.parse(await readFile(new URL('./fixtures/dz23-active-cli-catalog.json', import.meta.url), 'utf8'));
  assert.equal(source.source_commit, '2a2c8085b7e41a52154f54d48647158780845191');
  assert.match(source.source_sha256, /^[a-f0-9]{64}$/);
  const destination = new Map(CLI_DISCOVERY_CATALOG.map(entry => [entry.id, entry]));
  assert.equal(destination.size, CLI_DISCOVERY_CATALOG.length);
  for (const entry of source.catalog) {
    const current = destination.get(entry.id);
    assert.ok(current, `missing CLI ${entry.id}`);
    for (const key of Object.keys(entry)) assert.deepEqual(current[key], entry[key], `${entry.id}.${key}`);
  }
});
