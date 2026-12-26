import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {ProjectMemory} from '../src/memory.js';

test('stdio server loads persisted model verification before listing models', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'parallax-server-status-'));
  const memory = new ProjectMemory(root);
  await memory.updateProviderStatus('openai', () => ({models: [{model:'fixture-model', inference_verified:true}]}));
  const client = new Client({name:'status-test', version:'1.0.0'});
  const server = new URL('../src/server.js', import.meta.url).href;
  const transport = new StdioClientTransport({command:process.execPath,
    args:['--input-type=module', '-e', `import {serve} from ${JSON.stringify(server)}; await serve(['--stdio','--no-queue-recovery'])`],
    env:{PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, DZ23_STATE_DIR:root,
      DZ23_ROTATION:'openai:fixture-model', DZ23_SHARED_COOLDOWNS:'false',
      OPENAI_API_KEY:'synthetic-fixture-key', DZ23_ALLOW_PAID:'true'}, stderr:'pipe'});
  try {
    await client.connect(transport);
    const response = await client.callTool({name:'list_models', arguments:{}});
    assert.notEqual(response.isError, true);
    const rows = JSON.parse(response.content[0].text);
    assert.equal(rows.find(row => row.provider === 'openai' && row.model === 'fixture-model')?.inference_verified, true);
  } finally {
    await client.close();
    await fs.rm(root, {recursive:true, force:true, maxRetries:5, retryDelay:100});
  }
});
