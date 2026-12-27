type HistorySession = { id: string; title?: string; messages: Array<{ role: 'user' | 'assistant'; content: string }> }

/** Main-process validation of a live, visible conversation projection. */
export class ConversationHistoryState {
  private sessions = new Map<string, HistorySession>()

  update(value: unknown): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid history update')
    const { reset, removed, sessions } = value as Record<string, unknown>
    if (typeof reset !== 'boolean' || !Array.isArray(removed) || !Array.isArray(sessions)
      || removed.length > 100000 || sessions.length > 100000) throw new Error('Invalid history update')
    const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)
    if (!removed.every(validId)) throw new Error('Invalid history ID')
    const next = reset ? new Map<string, HistorySession>() : new Map(this.sessions)
    for (const id of removed) next.delete(id)
    for (const raw of sessions) {
      if (!raw || typeof raw !== 'object' || !validId(raw.id)) throw new Error('Invalid history ID')
      // Invalid or oversized sessions are unavailable, including any older copy.
      const projected = this.project(raw)
      if (projected) next.set(raw.id, projected)
      else next.delete(raw.id)
    }
    this.sessions = next
  }

  private project(raw: Record<string, unknown>): HistorySession | undefined {
    if (typeof raw.id !== 'string' || !Array.isArray(raw.messages) || raw.messages.length > 500) return undefined
    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = []
    let bytes = 0
    for (const item of raw.messages) {
      if (!item || (item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') return undefined
      bytes += Buffer.byteLength(item.content, 'utf8')
      if (bytes > 256 * 1024) return undefined
      messages.push({ role: item.role, content: item.content })
    }
    return { id: raw.id, messages, ...(typeof raw.title === 'string' ? { title: raw.title.slice(0, 120) } : {}) }
  }

  read(id: string): unknown {
    const session = this.sessions.get(id)
    if (!session) throw new Error('Conversation unavailable')
    return structuredClone(session)
  }

  clear(): void { this.sessions.clear() }
}
