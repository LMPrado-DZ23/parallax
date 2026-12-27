import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '../lib/types'

const hooks = vi.hoisted(() => ({
  reader: undefined as undefined | ((id: string) => unknown),
  invalidate: vi.fn(),
}))
vi.mock('./conversation-history-sync', async importOriginal => ({
  ...await importOriginal<typeof import('./conversation-history-sync')>(),
  conversationHistorySync: {
    register: (reader: (id: string) => unknown) => { hooks.reader = reader },
    invalidate: hooks.invalidate,
  },
}))
import { useStore } from './index'

const session = (id = 'one') => ({ id, title: 'Title', messages: [{ id: 'm', role: 'user', content: 'original' }] }) as Session

beforeEach(() => {
  hooks.invalidate.mockReset()
  useStore.setState({ hydrated: false, sessions: { one: session() } })
})

describe('live history store integration', () => {
  it('does not revoke grants during additive streaming', () => {
    useStore.setState({ hydrated: true })
    hooks.reader?.('one')
    useStore.getState().appendToMessage('one', 'm', ' more', '')
    expect(hooks.invalidate).not.toHaveBeenCalled()
    expect(hooks.reader?.('one')).toMatchObject({ messages: [{ content: 'original more' }] })
  })

  it('refuses reads before hydration and reads current state after hydration, including deletion', () => {
    expect(hooks.reader?.('one')).toBeNull()
    useStore.setState({ hydrated: true })
    expect(hooks.reader?.('one')).toMatchObject({ id: 'one', messages: [{ content: 'original' }] })
    useStore.getState().deleteSession('one')
    expect(hooks.invalidate).toHaveBeenCalledOnce()
    expect(hooks.reader?.('one')).toBeNull()
  })

  it('revokes before replacing content via a transform, and before import with the same ID', () => {
    useStore.setState({ hydrated: true })
    hooks.invalidate.mockImplementation(() => {
      expect(useStore.getState().sessions.one.messages[0].content).toBe('original')
    })
    useStore.getState().appendToMessage('one', 'm', '', '', () => 'replacement')
    expect(hooks.reader?.('one')).toMatchObject({ messages: [{ content: 'replacement' }] })
    hooks.invalidate.mockReset()
    hooks.invalidate.mockImplementation(() => expect(useStore.getState().sessions.one.messages[0].content).toBe('replacement'))
    useStore.getState().importSessions([session()])
    expect(hooks.invalidate).toHaveBeenCalledOnce()
  })

  it('preserves state when revocation fails before clear, delete, import or content replacement', () => {
    useStore.setState({ hydrated: true })
    hooks.invalidate.mockImplementation(() => { throw new Error('revocation failed') })
    const actions = useStore.getState()
    for (const action of [() => actions.deleteAllSessions(), () => actions.deleteSession('one'),
      () => actions.importSessions([session()]), () => actions.appendToMessage('one', 'm', '', '', () => ''),
      () => actions.updateSession('one', { messages: [] }), () => actions.renameSession('one', 'renamed')]) {
      expect(action).toThrow('revocation failed')
      expect(useStore.getState().sessions.one.messages[0].content).toBe('original')
    }
  })
})
