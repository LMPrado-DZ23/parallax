import type { Message, Participant, Session } from './types'

export interface GroupComparisonEntry {
  session: Session
  message: Message
  participant?: Participant
}

/** Collect only regular replies to this user turn, including later debate rounds. */
export function groupComparison(session: Session | undefined, userMessageId: string): {
  prompt: string
  entries: GroupComparisonEntry[]
} {
  if (!session || session.kind !== 'group') return { prompt: '', entries: [] }
  const index = session.messages.findIndex((m) => m.id === userMessageId && m.role === 'user')
  if (index < 0) return { prompt: '', entries: [] }
  const participants = new Map(session.participants.map((p) => [p.id, p]))
  const entries: GroupComparisonEntry[] = []
  for (const message of session.messages.slice(index + 1)) {
    if (message.role === 'user') break
    if (message.kind === 'synthesis') continue
    entries.push({ session, message, participant: participants.get(message.participantId ?? '') })
  }
  return { prompt: session.messages[index].content, entries }
}
