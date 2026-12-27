import { randomBytes } from 'node:crypto'

export type ConversationHistoryDependencies = {
  /** Read one persisted session from the trusted desktop storage adapter. */
  readSession: (id: string) => Promise<unknown>
  /** Must show a native dialog in the trusted desktop window. */
  confirm: (disclosure: { conversationId: string; message: string; detail: string }, signal: AbortSignal) => Promise<boolean>
}

const ID = /^[A-Za-z0-9_-]{1,128}$/
const CAPABILITY = /^[a-f0-9]{64}$/
const MAX_MESSAGES = 500
const MAX_BYTES = 256 * 1024

function conversationId(value: unknown): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error('Invalid conversation ID')
  return value
}

function capability(value: unknown): string {
  if (typeof value !== 'string' || !CAPABILITY.test(value)) throw new Error('Invalid history capability')
  return value
}

/** Export only visible message text. Never return prompts, attachment context, reasoning or provider settings. */
function projectSession(value: unknown, id: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Conversation unavailable')
  const session = value as Record<string, unknown>
  if (session.id !== id || !Array.isArray(session.messages) || session.messages.length > MAX_MESSAGES) {
    throw new Error('Conversation unavailable or exceeds history limit')
  }
  const messages = session.messages.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid conversation message')
    const message = item as Record<string, unknown>
    if ((message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string') {
      throw new Error('Invalid conversation message')
    }
    return { role: message.role, content: message.content }
  })
  const result = { conversation_id: id, messages }
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > MAX_BYTES) throw new Error('Conversation exceeds history limit')
  return result
}

/**
 * Main-process capability service. Grants are volatile and scoped to one conversation.
 * The MCP transport must never expose the desktop revocation-all method or bypass requestAccess.
 */
export class ConversationHistoryConsent {
  private readonly grants = new Map<string, string>()
  private epoch = 0
  private pending: AbortController | undefined

  constructor(private readonly deps: ConversationHistoryDependencies) {}

  async requestAccess(value: unknown, signal?: AbortSignal): Promise<{ status: 'cancelled' } | { status: 'granted'; capability: string }> {
    const id = conversationId(value)
    if (this.pending || signal?.aborted) return { status: 'cancelled' }
    const controller = new AbortController()
    this.pending = controller
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    try {
      const epoch = this.epoch
      // Verify existence and bounds before asking. The session may change before a subsequent read.
      const session = await this.deps.readSession(id)
      projectSession(session, id)
      const rawTitle = (session as Record<string, unknown>).title
      const title = typeof rawTitle === 'string' ? rawTitle.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 120) : ''
      if (epoch !== this.epoch || controller.signal.aborted) return { status: 'cancelled' }
      const accepted = await this.deps.confirm({
        conversationId: id,
        message: 'Autorizar leitura do histórico desta conversa pelo MCP?',
        detail: (title ? 'Título: ' + title + '\n' : '') + 'Conversa: ' + id + '\nO acesso inclui o texto visível das mensagens desta conversa, inclusive novas mensagens até a revogação ou encerramento do aplicativo.',
      }, controller.signal)
      if (!accepted || epoch !== this.epoch || controller.signal.aborted) return { status: 'cancelled' }
      const token = randomBytes(32).toString('hex')
      this.grants.set(token, id)
      return { status: 'granted', capability: token }
    } finally {
      signal?.removeEventListener('abort', abort)
      if (this.pending === controller) this.pending = undefined
    }
  }

  async read(value: unknown, selectedId: unknown) {
    const token = capability(value)
    const id = conversationId(selectedId)
    if (this.grants.get(token) !== id) throw new Error('History access denied')
    const session = await this.deps.readSession(id)
    // Revocation during an asynchronous read must prevent disclosure.
    if (this.grants.get(token) !== id) throw new Error('History access denied')
    return projectSession(session, id)
  }

  revoke(value: unknown): boolean {
    return this.grants.delete(capability(value))
  }

  /** Desktop-only action, also invalidates outstanding consent dialogs. */
  revokeAll(): void {
    this.epoch++
    this.pending?.abort()
    this.grants.clear()
  }
}
