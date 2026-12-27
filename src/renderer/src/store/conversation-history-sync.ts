import type { Session } from '../lib/types'

type HistoryWindow = { parallaxHistoryState?: {
  invalidate(): boolean
  registerReader(reader: (id: string) => unknown): void
} }

/** Project the current store only on a desktop read request. */
export function projectLiveConversation(session: Session | undefined) {
  if (!session || !Array.isArray(session.messages) || session.messages.length > 500) return null
  let size = 0
  const messages = []
  for (const message of session.messages) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string') return null
    size += message.content.length
    if (size > 256 * 1024) return null
    messages.push({ role: message.role, content: message.content })
  }
  return { id: session.id, title: session.title, messages }
}

export function createConversationHistorySync(desktop: HistoryWindow['parallaxHistoryState']) {
  let armed = false
  return {
    register(read: (id: string) => unknown) {
      desktop?.registerReader(id => {
        armed = true
        return read(id)
      })
    },
    invalidate() {
      // No grant or pending confirmation can exist before a read is requested.
      if (!armed) return
      if (!desktop?.invalidate()) throw new Error('Não foi possível revogar o acesso ao histórico')
      armed = false
    },
  }
}

const desktop = typeof window === 'undefined' ? undefined : (window as unknown as HistoryWindow).parallaxHistoryState
export const conversationHistorySync = createConversationHistorySync(desktop)
