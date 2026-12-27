import { describe, expect, it, vi } from 'vitest'
import { createConversationHistorySync, projectLiveConversation } from './conversation-history-sync'
import type { Session } from '../lib/types'

describe('live history synchronization', () => {
  it('only invalidates after a read, and retries after a failed synchronous revocation', () => {
    let read!: (id: string) => unknown
    const invalidate = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
    const sync = createConversationHistorySync({ invalidate, registerReader: fn => { read = fn } })
    sync.register(id => ({ id }))
    sync.invalidate()
    expect(invalidate).not.toHaveBeenCalled()
    expect(read('one')).toEqual({ id: 'one' })
    expect(() => sync.invalidate()).toThrow('revogar')
    sync.invalidate()
    sync.invalidate()
    expect(invalidate).toHaveBeenCalledTimes(2)
  })

  it('projects current visible messages and rejects absent or invalid sessions', () => {
    const session = { id: 'one', title: 'Title', messages: [{ role: 'user', content: 'current', reasoning: 'private' }] } as unknown as Session
    expect(projectLiveConversation(session)).toEqual({ id: 'one', title: 'Title', messages: [{ role: 'user', content: 'current' }] })
    session.messages = []
    expect(projectLiveConversation(session)?.messages).toEqual([])
    expect(projectLiveConversation(undefined)).toBeNull()
    session.messages = [{ role: 'system', content: 'private' }] as unknown as Session['messages']
    expect(projectLiveConversation(session)).toBeNull()
  })

  it('does not send IPC per streamed token without intervening reads', () => {
    let read!: (id: string) => unknown
    const invalidate = vi.fn(() => true)
    const sync = createConversationHistorySync({ invalidate, registerReader: fn => { read = fn } })
    sync.register(() => null)
    read('one')
    for (let i = 0; i < 10000; i++) sync.invalidate()
    expect(invalidate).toHaveBeenCalledTimes(1)
  })
})
