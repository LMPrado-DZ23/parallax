import { randomUUID } from 'node:crypto'
import { ConversationHistoryState } from './conversation-history-state'

/** Correlate a trusted desktop response with the read that requested it. */
export class LiveConversationHistoryReader {
  private pending = new Map<string, { id: string; finish: (value: unknown) => void; fail: () => void }>()

  constructor(private send: (requestId: string, id: string) => void) {}

  read(id: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const requestId = randomUUID()
      const timer = setTimeout(() => { this.pending.delete(requestId); reject(new Error('Conversation unavailable')) }, 5000)
      const fail = () => { clearTimeout(timer); this.pending.delete(requestId); reject(new Error('Conversation unavailable')) }
      this.pending.set(requestId, { id, fail, finish: value => {
        try {
          const state = new ConversationHistoryState()
          state.update({ reset: true, removed: [], sessions: [value] })
          const session = state.read(id)
          clearTimeout(timer)
          this.pending.delete(requestId)
          resolve(session)
        } catch { fail() }
      } })
      try { this.send(requestId, id) } catch { fail() }
    })
  }

  receive(requestId: unknown, value: unknown): void {
    if (typeof requestId !== 'string') return
    this.pending.get(requestId)?.finish(value)
  }

  cancel(): void {
    for (const request of this.pending.values()) request.fail()
  }
}
