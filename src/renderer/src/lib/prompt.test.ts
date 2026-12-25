import { describe, expect, it } from 'vitest'
import { authorName, chatTurns, groupTurns, handleFor, parseMentions, stripSpeakerPrefix, synthesisSystemPrompt, systemPromptFor } from './prompt'
import type { Message, Participant, Session, Settings } from './types'

const alice: Participant = { id: 'a', providerId: 'p', modelId: 'm1', name: 'Claude Opus 5.5', color: '#000' }
const bob: Participant = { id: 'b', providerId: 'p', modelId: 'm2', name: 'GPT', color: '#111' }

let n = 0
const msg = (role: Message['role'], content: string, participantId?: string, extra: Partial<Message> = {}): Message => ({
  id: String(n++),
  role,
  content,
  createdAt: n,
  participantId,
  status: 'done',
  ...extra,
})

const group = (messages: Message[]): Session => ({
  id: 's',
  title: 't',
  kind: 'group',
  participants: [alice, bob],
  messages,
  createdAt: 0,
  updatedAt: 0,
})

const settings = {
  defaultSystemPrompt: '',
  group: { rounds: 1, order: 'sequential', announceRoster: true },
} as unknown as Settings

describe('groupTurns', () => {
  it("labels other speakers and keeps the model's own replies as assistant turns", () => {
    const history = [msg('user', 'Hi all'), msg('assistant', 'Hello from Claude', 'a'), msg('assistant', 'Hello from GPT', 'b')]
    expect(groupTurns(group(history), alice, history)).toEqual([
      { role: 'user', content: '[User]: Hi all' },
      { role: 'assistant', content: 'Hello from Claude' },
      { role: 'user', content: '[GPT]: Hello from GPT' },
    ])
  })

  it('merges consecutive user turns into one', () => {
    const history = [msg('user', 'Question'), msg('assistant', 'First answer', 'a')]
    expect(groupTurns(group(history), bob, history)).toEqual([
      { role: 'user', content: '[User]: Question\n\n[Claude Opus 5.5]: First answer' },
    ])
  })

  it('skips failed and empty replies and ends on a user turn', () => {
    const history = [
      msg('user', 'Go'),
      msg('assistant', 'Mine', 'a'),
      msg('assistant', '', 'b', { status: 'error', error: 'boom' }),
    ]
    const turns = groupTurns(group(history), alice, history)
    expect(turns.at(-1)).toEqual({ role: 'user', content: '[System]: It is your turn again.' })
    expect(turns.some((t) => t.content.includes('boom'))).toBe(false)
  })
})

describe('chatTurns', () => {
  it('maps roles directly and drops refused replies', () => {
    const history = [msg('user', 'q'), msg('assistant', 'partial', 'a', { status: 'refused' }), msg('user', 'q2')]
    expect(chatTurns(history)).toEqual([{ role: 'user', content: 'q\n\nq2' }])
  })
})

describe('systemPromptFor', () => {
  it('não corta instruções longas (32.768+ caracteres)', () => {
    const long = 'x'.repeat(40_000)
    const withLong = { ...settings, defaultSystemPrompt: long } as unknown as Settings
    const prompt = systemPromptFor(group([]), alice, withLong)!
    expect(prompt.length).toBeGreaterThanOrEqual(40_000)
    expect(prompt).toContain(long)
  })

  it('usa a instrução de grupo em português, com o elenco e a crítica explícita', () => {
    const prompt = systemPromptFor(group([]), alice, settings)!
    expect(prompt).toContain('Você é "Claude Opus 5.5"')
    expect(prompt).toContain('As outras IAs participantes são: GPT.')
    expect(prompt).toContain('faça uma crítica concreta à resposta anterior')
  })

  it('deixa o dono substituir a instrução do grupo', () => {
    const custom = {
      ...settings,
      group: { ...settings.group, instructions: 'Responda em tópicos curtos.' },
    } as Settings
    const prompt = systemPromptFor(group([]), alice, custom)!
    expect(prompt).toContain('Responda em tópicos curtos.')
    expect(prompt).not.toContain('faça uma crítica concreta à resposta anterior')
  })

  it('soma mestre, conversa e persona, nessa ordem', () => {
    const custom = { ...settings, defaultSystemPrompt: 'MESTRE' } as Settings
    const withConversation = { ...group([]), systemPrompt: 'CONVERSA' }
    const prompt = systemPromptFor(withConversation, { ...alice, systemPrompt: 'PERSONA' }, custom)!
    const master = prompt.indexOf('MESTRE')
    const conversation = prompt.indexOf('CONVERSA')
    const persona = prompt.indexOf('PERSONA')
    expect(master).toBeGreaterThanOrEqual(0)
    expect(conversation).toBeGreaterThan(master)
    expect(persona).toBeGreaterThan(conversation)
  })

  it('a conversa pode ignorar a mestre sem perder a própria instrução', () => {
    const custom = { ...settings, defaultSystemPrompt: 'MESTRE' } as Settings
    const withConversation = { ...group([]), systemPrompt: 'CONVERSA', ignoreMaster: true }
    const prompt = systemPromptFor(withConversation, alice, custom)!
    expect(prompt).not.toContain('MESTRE')
    expect(prompt).toContain('CONVERSA')
  })

  it('a síntese soma as camadas e acrescenta a instrução de fechamento padrão', () => {
    const custom = { ...settings, defaultSystemPrompt: 'MESTRE' } as Settings
    const prompt = synthesisSystemPrompt({ ...group([]), systemPrompt: 'CONVERSA' }, alice, custom)!
    expect(prompt.indexOf('MESTRE')).toBeGreaterThanOrEqual(0)
    expect(prompt.indexOf('CONVERSA')).toBeGreaterThan(prompt.indexOf('MESTRE'))
    expect(prompt).toContain('entregue SOMENTE a versão final consolidada')
  })

  it('a síntese usa o texto do modelo de objetivo quando existe', () => {
    const custom = { ...settings, defaultSystemPrompt: 'MESTRE' } as Settings
    const prompt = synthesisSystemPrompt({ ...group([]), synthesisPrompt: 'Entregue o PLANO em fatias.' }, alice, custom)!
    expect(prompt).toContain('Entregue o PLANO em fatias.')
    expect(prompt).not.toContain('entregue SOMENTE a versão final consolidada')
  })
})

describe('stripSpeakerPrefix', () => {
  it.each([
    ['[GPT]: Sure', 'Sure'],
    ['GPT: Sure', 'Sure'],
    ['**GPT:** Sure', 'Sure'],
    ['**GPT**: Sure', 'Sure'],
    ['GPTs are great', 'GPTs are great'],
  ])('%s', (input, expected) => {
    expect(stripSpeakerPrefix(input, 'GPT')).toBe(expected)
  })
})

describe('parseMentions', () => {
  it('direciona menções com acentos e nomes Unicode ao participante correto', () => {
    const joao = { ...alice, id: 'joao', name: 'João' }
    const miku = { ...bob, id: 'miku', name: '美久' }
    expect(handleFor(joao.name)).toBe('joao')
    expect(handleFor(miku.name)).toBe('美久')
    expect(parseMentions('@João responda', [joao, miku])).toEqual(['joao'])
    expect(parseMentions('@Joa\u0303o responda', [joao, miku])).toEqual(['joao'])
    expect(parseMentions('@美久 responda', [joao, miku])).toEqual(['miku'])
  })

  it('matches full handles and prefixes of three or more characters', () => {
    expect(parseMentions('@claude-opus-5-5 what do you think?', [alice, bob])).toEqual(['a'])
    expect(parseMentions('@cla and @gpt', [alice, bob]).sort()).toEqual(['a', 'b'])
    expect(parseMentions('@cl hello', [alice, bob])).toEqual([])
  })
})

describe('nome depois de trocar o modelo de um participante', () => {
  const seat: Participant = { id: 'p1', providerId: 'gemini', modelId: 'default', name: 'Gemini CLI', color: '#000' }
  const old: Message = {
    id: 'm1', role: 'assistant', content: '56', createdAt: 1, participantId: 'p1', status: 'done',
    model: { providerId: 'codex', modelId: 'default', label: 'Codex CLI' },
  }

  it('a resposta antiga mantém o nome de quem escreveu; renomear sem trocar vale para tudo', () => {
    expect(authorName(old, seat)).toBe('Codex CLI')
    expect(authorName({ ...old, model: { providerId: 'gemini', modelId: 'default', label: 'Antigo' } }, seat)).toBe('Gemini CLI')
  })

  it('a IA nova recebe a resposta antiga como fala de outra', () => {
    const session = { participants: [seat] } as unknown as Session
    const turns = groupTurns(session, seat, [old])
    expect(turns.map((t) => t.role)).not.toContain('assistant')
    expect(turns.map((t) => t.content).join(' ')).toContain('[Codex CLI]: 56')
  })
})
