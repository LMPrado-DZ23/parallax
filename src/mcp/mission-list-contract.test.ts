import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

it('accepts decimal mission cursors in the advertised schema and forwards them unchanged', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parallax-mission-list-'))
  const listMissions = vi.fn(async () => ({ missions: [], next_cursor: null }))
  const deny = async (): Promise<never> => { throw new Error('External access disabled') }
  const app = createParallaxServer({ env: {}, dataDir: root, fetch: deny, openUrl: deny,
    runtimeBridge: { listMissions } as unknown as ParallaxRuntimeBridge })
  const client = new Client({ name: 'mission-list-contract-test', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const project_id = `parallax-${'a'.repeat(32)}`
  try {
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    const tool = (await client.listTools()).tools.find(item => item.name === 'mission_list')!
    const cursorSchema = tool.inputSchema.properties?.cursor as { pattern: string }
    expect(new RegExp(cursorSchema.pattern).test('50')).toBe(true)
    for (const cursor of ['', 'abc', '\\d', '1'.repeat(17)]) {
      expect((await client.callTool({ name: 'mission_list', arguments: { project_id, cursor } })).isError).toBe(true)
    }
    expect(listMissions).not.toHaveBeenCalled()
    for (const cursor of ['0', '50', '1234567890123456']) {
      expect((await client.callTool({ name: 'mission_list', arguments: { project_id, cursor } })).isError).not.toBe(true)
      expect(listMissions).toHaveBeenLastCalledWith({ project_id, limit: 50, cursor })
    }
    expect((await client.callTool({ name: 'mission_list', arguments: { project_id, limit: 2 } })).isError).not.toBe(true)
    expect(listMissions).toHaveBeenLastCalledWith({ project_id, limit: 2 })
  } finally {
    await client.close()
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
