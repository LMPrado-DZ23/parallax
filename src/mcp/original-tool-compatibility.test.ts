import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

it('does not expose unsafe original aliases or dispatch without explicit policy and confirmation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'parallax-compat-'))
  const startOriginalMission = vi.fn()
  const verifyModel = vi.fn()
  const deny = async (): Promise<never> => { throw new Error('External access disabled') }
  const app = createParallaxServer({ env: {}, dataDir: directory, fetch: deny, openUrl: deny,
    runtimeBridge: { startOriginalMission, verifyModel } as unknown as ParallaxRuntimeBridge })
  const client = new Client({ name: 'compatibility-test', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  try {
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    const { tools } = await client.listTools()
    const names = tools.map(tool => tool.name)
    expect(names).not.toContain('health_check')
    expect(names).not.toContain('mission_start')
    expect(names).toEqual(expect.arrayContaining(['verify_model', 'mission_start_original', 'mission_start_analyze']))
    const mission = await client.callTool({ name: 'mission_start_original', arguments: { request: { goal: 'Synthetic test' } } })
    expect(mission.isError).toBe(true)
    const verification = await client.callTool({ name: 'verify_model', arguments: {
      request_id: '123e4567-e89b-42d3-a456-426614174000', target: 'openai:test', confirm_billable: false,
      base_url: 'https://example.invalid/v1', auth_source: 'key', input_price_per_million_usd: 1,
      output_price_per_million_usd: 1,
    } })
    expect(verification.isError).toBe(true)
    expect(startOriginalMission).not.toHaveBeenCalled()
    expect(verifyModel).not.toHaveBeenCalled()
  } finally {
    await client.close()
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
