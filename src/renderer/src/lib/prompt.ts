// Turns a session's history into the message list one model should see.
import type { ChatTurn } from './providers/types'
import type { GroupSettings, Message, Participant, Session, Settings } from './types'

const usable = (m: Message) => m.content.trim().length > 0 && m.status !== 'error' && m.status !== 'refused'

/** The settings a system prompt depends on (the plugin passes just these). */
export type PromptSettings = Pick<Settings, 'defaultSystemPrompt'> & {
  group: Pick<GroupSettings, 'announceRoster' | 'instructions'>
}

/** The built-in ask; the user can replace it in Ajustes → Grupo. */
export const DEFAULT_GROUP_INSTRUCTIONS =
  'Construa sobre o que os outros disseram, discorde quando fizer sentido e faça uma crítica concreta à resposta anterior: ' +
  'o que está fraco, o que falta e o que você mudaria. Seja direto e específico, sem elogio automático.'

/** Suggested starting point for the master instruction; the field stays free. */
export const DEFAULT_MASTER_PROMPT = [
  'Você é um arquiteto de prompts e projetos.',
  'Antes de responder, verifique se falta contexto essencial: se faltar, faça até três perguntas objetivas em vez de supor.',
  'Quando precisar supor, marque cada hipótese como "Hipótese:" e siga.',
  'Entregue a resposta em seções curtas com títulos.',
  'Inclua sempre critérios de aceite verificáveis, riscos com a mitigação e o próximo passo.',
].join(' ')

/** Default closing instruction when the conversation has no synthesis of its own. */
export const SYNTHESIS_RULES = [
  'Você está encerrando um debate entre várias IAs.',
  'Leia todas as falas anteriores e entregue SOMENTE a versão final consolidada, em Markdown.',
  'Não repita o debate, não resuma quem disse o quê e não fale em nome dos outros participantes.',
  'Incorpore as melhores contribuições e resolva as divergências; se algo continuar em aberto, diga em uma linha.',
].join(' ')

/**
 * The synthesis turn: the seat's normal layers plus the closing instruction.
 * A conversation may replace the closing text with its own (session.synthesisPrompt).
 */
export function synthesisSystemPrompt(
  session: Session,
  participant: Participant,
  settings: PromptSettings,
): string | undefined {
  return [
    systemPromptFor(session, participant, settings),
    (session.synthesisPrompt ?? '').trim() || SYNTHESIS_RULES,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function systemPromptFor(session: Session, participant: Participant, settings: PromptSettings): string | undefined {
  // Fixed order, summed: master -> conversation -> persona -> group rules.
  const master = settings.defaultSystemPrompt.trim()
  const parts = [
    !session.ignoreMaster && master ? master : '',
    (session.systemPrompt ?? '').trim(),
    (participant.systemPrompt ?? '').trim(),
  ].filter(Boolean)
  if (session.kind === 'group') parts.push(groupInstructions(session, participant, settings.group))
  return parts.length ? parts.join('\n\n') : undefined
}

function groupInstructions(
  session: Session,
  me: Participant,
  options: Pick<GroupSettings, 'announceRoster' | 'instructions'>,
): string {
  const others = session.participants.filter((p) => p.id !== me.id && !p.muted).map((p) => p.name)
  const roster = options.announceRoster && others.length ? ` As outras IAs participantes são: ${others.join(', ')}.` : ''
  return (
    `Você é "${me.name}", uma de várias IAs numa conversa em grupo com uma pessoa usuária.${roster} ` +
    'As mensagens de todo mundo começam com o nome de quem falou entre colchetes, por exemplo "[Usuário]: ...". ' +
    `Responda apenas como ${me.name}, sem prefixo de nome, e nunca escreva falas dos outros participantes. ` +
    ((options.instructions ?? '').trim() || DEFAULT_GROUP_INSTRUCTIONS)
  )
}

/**
 * Attachment digests travel with the message so every provider sees them, but
 * they are never shown in the bubble (the UI renders a chip instead).
 */
function withContext(m: Message): string {
  return m.context ? `${m.context}\n\n---\n\n${m.content}` : m.content
}

/** A one-on-one chat: history maps directly onto user and assistant turns. */
export function chatTurns(messages: Message[]): ChatTurn[] {
  return normalize(
    messages.filter(usable).map((m) => ({ role: m.role, content: withContext(m) })),
    { opening: '(The conversation starts here.)', nudge: 'Please continue.' },
  )
}

/** Written by another model than the one now in this seat (the user swapped it). */
function fromEarlierModel(message: Message, participant: Participant): boolean {
  return !!message.model && (message.model.providerId !== participant.providerId || message.model.modelId !== participant.modelId)
}

/**
 * Who wrote an assistant message: the seat's current name, unless the seat has
 * since changed model, in which case the name the message was written under.
 */
export function authorName(message: Message, participant: Participant | undefined): string {
  if (participant && !fromEarlierModel(message, participant)) return participant.name
  return message.model?.label ?? participant?.name ?? 'Assistant'
}

/**
 * A group chat from one participant's point of view: its own replies are
 * assistant turns, and everything said by the user or other models becomes
 * user turns labelled with the speaker's name.
 */
export function groupTurns(session: Session, me: Participant, messages: Message[]): ChatTurn[] {
  const seats = new Map(session.participants.map((p) => [p.id, p]))
  const turns = messages.filter(usable).map((m): ChatTurn => {
    // Replies an earlier model gave in this seat are someone else's to the new one.
    if (m.role === 'assistant' && m.participantId === me.id && !fromEarlierModel(m, me)) return { role: 'assistant', content: withContext(m) }
    const speaker = m.role === 'user' ? 'User' : authorName(m, seats.get(m.participantId ?? ''))
    return { role: 'user', content: `[${speaker}]: ${withContext(m)}` }
  })
  return normalize(turns, { opening: '[System]: The conversation starts here.', nudge: '[System]: It is your turn again.' })
}

/** Merges consecutive same-role turns and makes the list start and end with a user turn. */
function normalize(turns: ChatTurn[], fillers: { opening: string; nudge: string }): ChatTurn[] {
  const out: ChatTurn[] = []
  for (const turn of turns) {
    const last = out[out.length - 1]
    if (last && last.role === turn.role) last.content += `\n\n${turn.content}`
    else out.push({ ...turn })
  }
  if (out.length && out[0].role === 'assistant') out.unshift({ role: 'user', content: fillers.opening })
  if (out.length && out[out.length - 1].role === 'assistant') out.push({ role: 'user', content: fillers.nudge })
  return out
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Removes a leading "[Name]:" or "**Name:**" that models sometimes copy from the transcript. */
export function stripSpeakerPrefix(text: string, name: string): string {
  const pattern = new RegExp(`^\\s*(?:\\*\\*)?\\[?${escapeRegExp(name)}\\]?(?:\\*\\*)?\\s*:(?:\\*\\*)?[ \\t]*`, 'i')
  return text.replace(pattern, '')
}

export function handleFor(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

/** Participants addressed with @handle in a message. A handle prefix of 3+ characters matches. */
export function parseMentions(text: string, participants: Participant[]): string[] {
  const ids = new Set<string>()
  for (const match of text.matchAll(/@([\p{L}\p{M}\p{N}_.-]+)/gu)) {
    const wanted = handleFor(match[1])
    if (!wanted) continue
    for (const p of participants) {
      const handle = handleFor(p.name)
      if (handle === wanted || (wanted.length >= 3 && handle.startsWith(wanted))) ids.add(p.id)
    }
  }
  return [...ids]
}

export function autoTitle(text: string): string {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ')
  return line.length > 52 ? `${line.slice(0, 51)}…` : line || 'Nova conversa'
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}
