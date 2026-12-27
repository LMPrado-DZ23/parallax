import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

it('lists only the selected runtime missions with bounded pagination', async () => {
  const inspect = vi.fn(async () => ({ missions: [{ mission_id: 'm1', status: 'paused' }], total: 1 }))
  const deny = async (): Promise<never> => { throw new Error('External access disabled') }
  const app = createParallaxServer({ env: {}, fetch: deny, openUrl: deny,
    runtimeBridge: { inspectAgentRuntimeTool: inspect } as unknown as ParallaxRuntimeBridge })
  const client = new Client({ name: 'runtime-list-test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  try {
    await app.server.connect(b)
    await client.connect(a)
    const tools = await client.listTools()
    expect(tools.tools.find(tool => tool.name === 'runtime_mission_list')?.annotations?.readOnlyHint).toBe(true)
    const result = await client.callTool({ name: 'runtime_mission_list', arguments: { limit: 1, cursor: '0' } })
    expect(result.isError).not.toBe(true)
    expect(inspect).toHaveBeenCalledWith({ tool: 'mission_list', arguments: { limit: 1, cursor: '0' } }, expect.anything())
    expect(JSON.parse((result.content as Array<{text: string}>)[0]!.text).total).toBe(1)
    for (const args of [{ limit: 201 }, { cursor: 'bad' }]) {
      expect((await client.callTool({ name: 'runtime_mission_list', arguments: args })).isError).toBe(true)
    }
    expect(inspect).toHaveBeenCalledTimes(1)
  } finally {
    await client.close()
    await app.close()
  }
})
