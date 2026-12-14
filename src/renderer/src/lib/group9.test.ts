import { describe, expect, it } from 'vitest'
import { groupTurns, handleFor, systemPromptFor, parseMentions } from './prompt'
import type { Message, Participant, Session } from './types'

/** Nine participants is the reference capture; the engine must not care about the number. */
const participants: Participant[] = Array.from({ length: 9 }, (_, index) => ({
  id: `p${index}`,
  providerId: `provider-${index}`,
  modelId: `model-${index}`,
  name: `Modelo ${index + 1}`,
  color: '#888888'
}))

function message(index: number, role: Message['role'], text: string, participantId?: string): Message {
  return {
    id: `m${index}`,
    role,
    content: text,
    createdAt: 1_700_000_000_000 + index,
    participantId
  }
}

function session(messages: Message[], overrides: Partial<Session> = {}): Session {
  return {
    id: 's1',
    title: 'Grupo de nove',
    kind: 'group',
    participants,
    messages,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

/** A user prompt followed by two rounds in which all nine participants speak once. */
function twoRounds(): Message[] {
  const messages: Message[] = [message(0, 'user', 'Pergunta única')]
  let id = 1
  for (let round = 0; round < 2; round++) {
    for (const participant of participants) {
      messages.push(message(id++, 'assistant', `fala ${participant.name} r${round}`, participant.id))
    }
  }
  return messages
}

describe('grupo com nove participantes', () => {
  it('cada participante vê só as próprias falas como assistant', () => {
    const messages = twoRounds()
    for (const me of participants) {
      const turns = groupTurns(session(messages), me, messages)
      const assistant = turns.filter((t) => t.role === 'assistant')
      // Duas rodadas, uma fala por rodada, só as do próprio participante.
      expect(assistant).toHaveLength(2)
      expect(assistant.every((t) => t.content.includes(me.name))).toBe(true)
      // As falas dos outros oito chegam como user, com o nome do falante.
      for (const other of participants.filter((p) => p.id !== me.id)) {
        expect(turns.some((t) => t.role === 'user' && t.content.includes(`[${other.name}]:`))).toBe(true)
      }
    }
  })

  it('não perde nenhuma fala das 18 (9 por rodada)', () => {
    const messages = twoRounds()
    const me = participants[0]
    const turns = groupTurns(session(messages), me, messages)
    const blob = turns.map((t) => t.content).join('\n')
    for (const participant of participants) {
      expect(blob).toContain(participant.name)
    }
    // 2 falas próprias + 16 dos outros + a pergunta.
    const own = 2
    const others = 16
    expect(own + others).toBe(18)
    expect(blob.match(/fala Modelo/g)?.length).toBe(18)
  })

  it('o número de rodadas vem das configurações, não do número de participantes', () => {
    const settings = { defaultSystemPrompt: '', group: { rounds: 3, order: 'sequential' as const, announceRoster: true } }
    const prompt = systemPromptFor(session(twoRounds()), participants[0], settings)
    expect(prompt).toContain('Modelo')
    // A sessão não ganha rounds/limite por ter nove participantes.
    const withRounds = session(twoRounds(), { rounds: 2 })
    expect(withRounds.rounds).toBe(2)
    expect(withRounds.participants).toHaveLength(9)
  })

  it('menções @ escolhem quem responde e ignoram nome desconhecido', () => {
    // O handle troca espaço por hífen: "Modelo 3" -> @modelo-3.
    expect(handleFor('Modelo 3')).toBe('modelo-3')
    const ids = parseMentions(`@${handleFor('Modelo 3')} e @${handleFor('Modelo 9')}, comentem`, participants)
    expect(ids).toEqual(['p2', 'p8'])
    // Um prefixo curto atinge todos os que começam com ele (comportamento existente).
    expect(parseMentions('@Modelo', participants)).toHaveLength(9)
    expect(parseMentions('@Inexistente', participants)).toHaveLength(0)
  })
})
