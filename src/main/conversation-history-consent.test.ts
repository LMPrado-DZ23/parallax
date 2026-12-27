import { describe, expect, it, vi } from 'vitest'
import { ConversationHistoryConsent } from './conversation-history-consent'

const session = (id: string) => ({
  id, systemPrompt: 'private', providers: [{ key: 'secret' }],
  messages: [{ role: 'user', content: 'hello', context: 'attachment' }, { role: 'assistant', content: 'world', reasoning: 'private' }],
})

function setup(accepted = true) {
  const readSession = vi.fn(async (id: string): Promise<unknown> => session(id))
  const confirm = vi.fn(async () => accepted)
  const service = new ConversationHistoryConsent({ readSession, confirm })
  return { service, readSession, confirm }
}

async function grant(service: ConversationHistoryConsent, id = 'session-1') {
  const result = await service.requestAccess(id)
  if (result.status !== 'granted') throw new Error('Consent denied')
  return result.capability
}

describe('conversation history desktop consent', () => {
  it('allows only one pending dialog and cancels it on client disconnect', async () => {
    const controller = new AbortController()
    let started!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    const confirm = vi.fn((_disclosure: unknown, signal: AbortSignal) => new Promise<boolean>(resolve => {
      started()
      signal.addEventListener('abort', () => resolve(false), { once: true })
    }))
    const service = new ConversationHistoryConsent({ readSession: async id => session(id), confirm })
    const first = service.requestAccess('session-1', controller.signal)
    await ready
    expect(await service.requestAccess('session-2')).toEqual({ status: 'cancelled' })
    controller.abort()
    expect(await first).toEqual({ status: 'cancelled' })
    expect(confirm).toHaveBeenCalledOnce()
  })

  it('exports only visible messages for the explicitly approved session', async () => {
    const { service, confirm } = setup()
    const token = await grant(service)
    expect(confirm).toHaveBeenCalledOnce()
    expect(confirm.mock.calls).toHaveLength(1)
    expect(await service.read(token, 'session-1')).toEqual({
      conversation_id: 'session-1',
      messages: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'world' }],
    })
    await expect(service.read(token, 'session-2')).rejects.toThrow('denied')
  })

  it('does not issue a capability after cancellation or for invalid IDs', async () => {
    const { service, readSession } = setup(false)
    expect(await service.requestAccess('session-1')).toEqual({ status: 'cancelled' })
    await expect(service.requestAccess('../other')).rejects.toThrow('Invalid conversation ID')
    expect(readSession).toHaveBeenCalledTimes(1)
    await expect(service.read('0'.repeat(64), 'session-1')).rejects.toThrow('denied')
  })

  it('revokes individual grants without revoking other grants', async () => {
    const { service } = setup()
    const first = await grant(service)
    const second = await grant(service, 'session-2')
    expect(service.revoke(first)).toBe(true)
    expect(service.revoke(first)).toBe(false)
    await expect(service.read(first, 'session-1')).rejects.toThrow('denied')
    expect((await service.read(second, 'session-2')).conversation_id).toBe('session-2')
    service.revokeAll()
    await expect(service.read(second, 'session-2')).rejects.toThrow('denied')
  })

  it('prevents disclosure when revoked during a pending storage read', async () => {
    const { service, readSession } = setup()
    const token = await grant(service)
    let finish!: (value: unknown) => void
    readSession.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const pending = service.read(token, 'session-1')
    service.revoke(token)
    finish(session('session-1'))
    await expect(pending).rejects.toThrow('denied')
  })

  it('invalidates an outstanding native confirmation on revokeAll', async () => {
    let finish!: (value: boolean) => void
    const confirm = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve }))
    const service = new ConversationHistoryConsent({ readSession: async id => session(id), confirm })
    const pending = service.requestAccess('session-1')
    await Promise.resolve()
    service.revokeAll()
    finish(true)
    expect(await pending).toEqual({ status: 'cancelled' })
  })

  it('rejects mismatched, oversized and malformed persisted data', async () => {
    const { service, readSession, confirm } = setup()
    readSession.mockResolvedValueOnce(session('other'))
    await expect(service.requestAccess('session-1')).rejects.toThrow('unavailable')
    readSession.mockResolvedValueOnce({ id: 'session-1', messages: [{ role: 'user', content: 'x'.repeat(300000) }] })
    await expect(service.requestAccess('session-1')).rejects.toThrow('limit')
    readSession.mockResolvedValueOnce({ id: 'session-1', messages: [{ role: 'system', content: 'private' }] })
    await expect(service.requestAccess('session-1')).rejects.toThrow('Invalid conversation message')
    expect(confirm).not.toHaveBeenCalled()
  })
})
