import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

it('preserves provider-only routing explanations and leaves eligibility to the local runtime', async () => {
  const moduleUrl = (name: string) => new URL(`../../integrations/agents-runtime/src/${name}.js`, import.meta.url).href
  const { explainRouting } = await import(/* @vite-ignore */ moduleUrl('insight-tools'))
  const { Router } = await import(/* @vite-ignore */ moduleUrl('core'))
  const { parseProviderTarget } = await import(/* @vite-ignore */ moduleUrl('provider-target'))
  const free = { name: 'local', defaultModel: 'm', model: 'm', enabled: true, baseURL: 'http://127.0.0.1:1234/v1', location: 'local', tier: 'local', privateEndpoint: true }
  const paid = { name: 'paid', defaultModel: 'm', model: 'm', enabled: true, baseURL: 'https://example.invalid', location: 'cloud', tier: 'paid' }
  const registry = { local: free, paid }
  const router = {
    cfg: { allowPaid: false, policy: 'free-first' }, registry,
    providerAdapter: { parseTarget: (target: string) => parseProviderTarget(target, registry) },
    availableTargets: () => [free], cooldowns: () => [],
    resolvePreferred: Router.prototype.resolvePreferred,
  }
  const inspectAgentRuntimeTool = vi.fn(async (input: { tool: string; arguments: Record<string, unknown> }) => {
    expect(input.tool).toBe('routing_explain')
    return explainRouting(router, input.arguments)
  })
  const dispatch = vi.fn()
  const directory = await mkdtemp(join(tmpdir(), 'parallax-routing-contract-'))
  const deny = async (): Promise<never> => { throw new Error('External access disabled') }
  const app = createParallaxServer({ env: {}, dataDir: directory, fetch: deny, openUrl: deny,
    runtimeBridge: { inspectAgentRuntimeTool, executeConsentedBillableTool: dispatch } as unknown as ParallaxRuntimeBridge })
  const client = new Client({ name: 'routing-contract-test', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  try {
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    async function explain(target: string) {
      const response = await client.callTool({ name: 'routing_explain', arguments: { target } })
      expect(response.isError).not.toBe(true)
      const content = response.content as Array<{ type: string; text?: string }>
      return JSON.parse(content[0]!.text!)
    }
    expect((await explain('local')).requested).toEqual({ target: 'local', allowed: true })
    expect((await explain('paid')).requested).toMatchObject({ target: 'paid', allowed: false, reason: 'paid_not_allowed' })
    expect((await explain('local:m')).requested).toEqual({ target: 'local:m', allowed: true })
    expect(inspectAgentRuntimeTool).toHaveBeenCalledTimes(3)
    const invalid = await client.callTool({ name: 'routing_explain', arguments: { target: 'local\nunsafe' } })
    expect(invalid.isError).toBe(true)
    expect(inspectAgentRuntimeTool).toHaveBeenCalledTimes(3)
    expect(dispatch).not.toHaveBeenCalled()
  } finally {
    await client.close()
    await app.close()
    await rm(directory, { recursive: true, force: true })
  }
})
