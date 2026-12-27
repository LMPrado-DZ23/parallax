import { describe, expect, it } from 'vitest'
import { groupComparison } from './group-comparison'
import type { Message, Session } from './types'

const participant = { id: 'p', providerId: 'provider', modelId: 'model', name: 'Reviewer', color: '#123456' }
const message = (id: string, role: Message['role'], extra: Partial<Message> = {}): Message =>
  ({ id, role, content: id, createdAt: 1, ...extra })
const session: Session = {
  id: 's', title: 'Debate', kind: 'group', createdAt: 1, updatedAt: 1,
  participants: [participant],
  messages: [
    message('q1', 'user'),
    message('a1', 'assistant', { participantId: 'p', status: 'done' }),
    message('a2', 'assistant', { participantId: 'p', status: 'streaming' }),
    message('summary', 'assistant', { kind: 'synthesis' }),
    message('q2', 'user'),
    message('a3', 'assistant', { status: 'error', error: 'Unavailable' }),
  ],
}

describe('groupComparison', () => {
  it('collects debate rounds for the selected turn and excludes synthesis and later questions', () => {
    const result = groupComparison(session, 'q1')
    expect(result.prompt).toBe('q1')
    expect(result.entries.map((e) => e.message.id)).toEqual(['a1', 'a2'])
    expect(result.entries[0].participant).toEqual(participant)
    expect(result.entries[1].message.status).toBe('streaming')
  })

  it('retains failed replies and handles removed participants', () => {
    const result = groupComparison(session, 'q2')
    expect(result.entries[0].message.status).toBe('error')
    expect(result.entries[0].participant).toBeUndefined()
  })

  it('rejects missing, assistant and non-group turn identifiers', () => {
    for (const result of [
      groupComparison(undefined, 'q1'), groupComparison(session, 'a1'),
      groupComparison(session, 'missing'), groupComparison({ ...session, kind: 'chat' }, 'q1'),
    ]) expect(result).toEqual({ prompt: '', entries: [] })
  })
})
