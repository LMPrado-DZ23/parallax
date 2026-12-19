import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAgentRuntimeHost } from './agent-runtime-host'

const roots: string[] = []
async function tempRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'parallax-agent-runtime-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('Agent runtime host', () => {
  it('does not inherit ambient provider configuration and keeps paid tools denied', async () => {
    const oldProviders = process.env.DZ23_PROVIDERS
    const oldSentinel = process.env.DZ23_SENTINEL_API_KEY
    process.env.DZ23_PROVIDERS = 'sentinel'
    process.env.DZ23_SENTINEL_API_KEY = 'synthetic-test-credential'
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      grants: { inventory: { scopes: ['admin:inventory'] } },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('provider_inventory')
      expect(names).not.toContain('delegate')
      const inventory = await host.executeTool('provider_inventory', {}, 'inventory')
      expect(inventory.ok).toBe(true)
      expect(Array.isArray(inventory.value)).toBe(true)
      expect(inventory.value.some((item: { provider: string }) => item.provider === 'sentinel')).toBe(false)
      expect(inventory.value.every((item: { credential_configured: boolean; enabled: boolean }) => !item.credential_configured && !item.enabled)).toBe(true)
      expect(JSON.stringify(inventory)).not.toContain('synthetic-test-credential')
      await expect(host.executeTool('delegate', { prompt: 'test' }, 'inventory')).rejects.toThrow('not authorized')
      await expect(host.executeTool('provider_inventory', {}, 'unknown')).rejects.toThrow('not authorized')
    } finally {
      await host.shutdown()
      if (oldProviders === undefined) delete process.env.DZ23_PROVIDERS
      else process.env.DZ23_PROVIDERS = oldProviders
      if (oldSentinel === undefined) delete process.env.DZ23_SENTINEL_API_KEY
      else process.env.DZ23_SENTINEL_API_KEY = oldSentinel
    }
  })

  it('rejects workspace reads outside the root granted by trusted composition', async () => {
    const userData = await tempRoot()
    const workspace = await tempRoot()
    const outside = await tempRoot()
    const host = createAgentRuntimeHost({
      userData,
      grants: { review: { scopes: ['workspace:read'], workspaceRoots: [workspace] } },
    })
    try {
      await host.init()
      expect(host.listTools().map((tool: { name: string }) => tool.name)).toContain('workspace_read')
      await expect(host.executeTool('workspace_read', { workspace: outside, path: '.' }, 'review')).rejects.toThrow()
    } finally {
      await host.shutdown()
    }
  })

  it('makes shutdown terminal for tool discovery and calls', async () => {
    const host = createAgentRuntimeHost({ userData: await tempRoot() })
    await host.init()
    await host.shutdown()
    expect(host.listTools()).toEqual([])
    await expect(host.executeTool('provider_inventory', {}, 'missing')).rejects.toThrow(/unavailable/i)
    await expect(host.init()).rejects.toThrow('shut down')
  })
})
