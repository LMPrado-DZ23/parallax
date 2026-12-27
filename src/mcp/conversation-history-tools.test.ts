import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

describe('conversation history MCP tools', () => {
  it('requires an explicit conversation and capability and delegates only scoped operations', async () => {
    const capability = 'a'.repeat(64)
    const bridge = {
      requestConversationHistory: vi.fn(async () => ({ status: 'granted', capability })),
      readConversationHistory: vi.fn(async () => ({ conversation_id: 'one', messages: [] })),
      revokeConversationHistory: vi.fn(async () => ({ revoked: true })),
    }
    const app = createParallaxServer({ runtimeBridge: bridge as unknown as ParallaxRuntimeBridge })
    const client = new Client({ name: 'test', version: '1' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    try {
      const call = (name: string, args: Record<string, string>) => client.callTool({ name, arguments: args })
      await call('conversation_history_request', { conversation_id: 'one' })
      expect(bridge.requestConversationHistory).toHaveBeenCalledWith('one', expect.objectContaining({ signal: expect.any(AbortSignal) }))
      const invalid = await call('conversation_history_read', { conversation_id: 'one' })
      expect(invalid.isError).toBe(true)
      expect(bridge.readConversationHistory).not.toHaveBeenCalled()
      await call('conversation_history_read', { conversation_id: 'one', capability })
      expect(bridge.readConversationHistory).toHaveBeenCalledWith('one', capability, expect.any(Object))
      await call('conversation_history_revoke', { capability })
      expect(bridge.revokeConversationHistory).toHaveBeenCalledWith(capability, expect.any(Object))
    } finally { await client.close(); await app.close() }
  })
})
