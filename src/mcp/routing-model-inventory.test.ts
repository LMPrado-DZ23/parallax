import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

it('reads routing targets locally and rejects mixed catalog filters', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'parallax-routing-models-'))
  const inspect = vi.fn(async () => [{ provider: 'local', model: 'test', inference_verified: false }])
  const deny = async (): Promise<never> => { throw new Error('External access disabled') }
  const app = createParallaxServer({ env: {}, dataDir: directory, fetch: deny, openUrl: deny,
    runtimeBridge: { inspectAgentRuntimeTool: inspect } as unknown as ParallaxRuntimeBridge })
  const client = new Client({ name: 'routing-models-test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await app.server.connect(b)
    await client.connect(a)
    const result = await client.callTool({ name: 'list_models', arguments: { routing_targets: true } })
    expect(result.isError).not.toBe(true)
    expect(inspect).toHaveBeenCalledWith({ tool: 'list_models', arguments: {} }, expect.anything())
    const content = result.content as Array<{ text: string }>
    expect(JSON.parse(content[0]!.text)).toEqual([{ provider: 'local', model: 'test', inference_verified: false }])
    const invalid = await client.callTool({ name: 'list_models', arguments: { routing_targets: true, refresh: true } })
    expect(invalid.isError).toBe(true)
    expect(inspect).toHaveBeenCalledTimes(1)
  } finally {
    await client.close()
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
