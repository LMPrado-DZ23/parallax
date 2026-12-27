import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { bindConversationHistoryNavigation } from './conversation-history-navigation'

it('revokes on main-frame navigation including reload', () => {
  const contents = new EventEmitter()
  const revoke = vi.fn()
  bindConversationHistoryNavigation(contents as unknown as WebContents, revoke)
  contents.emit('did-start-navigation', {}, 'file:///app', false, false)
  expect(revoke).not.toHaveBeenCalled()
  contents.emit('did-start-navigation', {}, 'file:///app', false, true)
  expect(revoke).toHaveBeenCalledOnce()
})
