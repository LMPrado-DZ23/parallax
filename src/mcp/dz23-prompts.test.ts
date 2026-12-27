import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { createParallaxServer } from './server'

describe('public DZ23 prompts', () => {
  it('exposes the runtime prompt contracts over MCP without a provider or desktop bridge', async () => {
    const runtimePath = '../../integrations/agents-runtime/src/mcp-resources.js'
    const runtime = await import(/* @vite-ignore */ runtimePath) as {
      listPrompts(): { prompts: Array<{ name: string; arguments?: Array<{ name: string }> }> }
      getPrompt(params: { name: string; arguments: Record<string, string> }): unknown
    }
    const parallax = createParallaxServer({ env: {}, runtimeBridge: undefined })
    const client = new Client({ name: 'prompt-contract-test', version: '1.0.0' })
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    try {
      await parallax.server.connect(serverSide)
      await client.connect(clientSide)
      expect(client.getServerCapabilities()?.prompts).toBeDefined()
      const listed = await client.listPrompts()
      expect(listed.prompts).toEqual(runtime.listPrompts().prompts)
      for (const prompt of listed.prompts) {
        const args = Object.fromEntries((prompt.arguments ?? []).map(arg => [arg.name, 'sample input']))
        expect(await client.getPrompt({ name: prompt.name, arguments: args }))
          .toEqual(runtime.getPrompt({ name: prompt.name, arguments: args }))
      }
    } finally {
      await client.close()
      await parallax.close()
    }
  })

  it('rejects unknown prompts, missing required arguments and unexpected or oversized arguments', async () => {
    const parallax = createParallaxServer({ env: {} })
    const client = new Client({ name: 'prompt-validation-test', version: '1.0.0' })
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    try {
      await parallax.server.connect(serverSide)
      await client.connect(clientSide)
      await expect(client.getPrompt({ name: 'missing' })).rejects.toThrow()
      await expect(client.getPrompt({ name: 'audit_project', arguments: { goal: ' ' } })).rejects.toThrow()
      await expect(client.getPrompt({ name: 'audit_project', arguments: { goal: 'ok', extra: 'x' } })).rejects.toThrow()
      await expect(client.getPrompt({ name: 'fix_bug', arguments: { bug: 'x'.repeat(8001) } })).rejects.toThrow()
      expect((await client.getPrompt({ name: 'fix_bug', arguments: { bug: 'x'.repeat(8000) } })).messages).toHaveLength(1)
    } finally {
      await client.close()
      await parallax.close()
    }
  })
})
