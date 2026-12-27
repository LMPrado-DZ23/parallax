import { describe, expect, it, vi } from 'vitest'
import { LiveConversationHistoryReader } from './conversation-history-live'
import { ConversationHistoryConsent } from './conversation-history-consent'

describe('live conversation history', () => {
  it('correlates and validates live responses, rejecting missing and mismatched sessions', async () => {
    const send = vi.fn()
    const reader = new LiveConversationHistoryReader(send)
    const pending = reader.read('one')
    const [request] = send.mock.calls[0]
    reader.receive(request, { id: 'other', messages: [] })
    await expect(pending).rejects.toThrow('unavailable')
    const next = reader.read('one')
    reader.receive(send.mock.calls[1][0], { id: 'one', messages: [{ role: 'user', content: 'now', secret: 'omit' }], settings: 'omit' })
    expect(await next).toEqual({ id: 'one', messages: [{ role: 'user', content: 'now' }] })
  })

  it('rejects malformed, oversized and cancelled reads', async () => {
    const send = vi.fn()
    const reader = new LiveConversationHistoryReader(send)
    const bad = reader.read('one')
    reader.receive(send.mock.calls[0][0], { id: 'one', messages: [{ role: 'system', content: 'private' }] })
    await expect(bad).rejects.toThrow('unavailable')
    const large = reader.read('one')
    reader.receive(send.mock.calls[1][0], { id: 'one', messages: [{ role: 'user', content: 'é'.repeat(140000) }] })
    await expect(large).rejects.toThrow('unavailable')
    const cancelled = reader.read('one')
    const rejection = expect(cancelled).rejects.toThrow('unavailable')
    reader.cancel()
    await rejection
    reader.receive(send.mock.calls[2][0], { id: 'one', messages: [] })
  })

  it('enforces the serialized UTF-8 limit including JSON escaping', async () => {
    const send = vi.fn()
    const reader = new LiveConversationHistoryReader(send)
    for (const content of ['a'.repeat(262144), '\n'.repeat(140000), 'é'.repeat(140000)]) {
      const pending = reader.read('one')
      const rejected = expect(pending).rejects.toThrow('unavailable')
      reader.receive(send.mock.calls.at(-1)![0], { id: 'one', messages: [{ role: 'user', content }] })
      await rejected
    }
  })

  it('cannot disclose an in-flight read or issue a grant after mutation revocation', async () => {
    const send = vi.fn()
    const reader = new LiveConversationHistoryReader(send)
    const consent = new ConversationHistoryConsent({ readSession: id => reader.read(id), confirm: async () => true })
    const pending = consent.requestAccess('one')
    const rejected = expect(pending).rejects.toThrow('unavailable')
    consent.revokeAll()
    reader.cancel()
    await rejected
    reader.receive(send.mock.calls[0][0], { id: 'one', messages: [] })
  })
})
