// Group "goal templates": a starting shape for a debate, not a new engine.
// Each one only sets rounds, speaking order, per-seat roles and the synthesis
// instruction. Everything stays editable in the group options afterwards.
import { ROLE_PRESETS } from './roles'
import type { Participant, Session, SpeakingOrder } from './types'

export interface GroupTemplate {
  id: string
  name: string
  description: string
  rounds: number
  order: SpeakingOrder
  /** Role ids from ROLE_PRESETS, assigned in participant order (cycled). */
  roles: string[]
  /** What the synthesizer is told to deliver. */
  synthesis: string
}

export const GROUP_TEMPLATES: GroupTemplate[] = [
  {
    id: 'criar-prompt',
    name: 'Criar prompt',
    description: 'Transforma um pedido vago no prompt completo, com variáveis e exemplo de uso.',
    rounds: 2,
    order: 'sequential',
    roles: ['redator', 'critico', 'especialista'],
    synthesis:
      'Entregue o PROMPT FINAL pronto para colar, em um bloco de código. Depois liste as variáveis a preencher ' +
      'e dê um exemplo de uso. Não inclua comentários sobre o debate.',
  },
  {
    id: 'revisar-texto',
    name: 'Revisar texto',
    description: 'Crítica linha a linha e devolve o texto revisado com as mudanças explicadas.',
    rounds: 2,
    order: 'sequential',
    roles: ['critico', 'redator', 'especialista'],
    synthesis:
      'Entregue o TEXTO REVISADO completo, pronto para uso, e em seguida uma lista curta do que mudou e por quê. ' +
      'Não devolva o texto antigo.',
  },
  {
    id: 'decidir',
    name: 'Decidir entre opções',
    description: 'Compara alternativas com critérios explícitos e fecha numa recomendação.',
    rounds: 2,
    order: 'sequential',
    roles: ['especialista', 'critico', 'advogado-do-diabo'],
    synthesis:
      'Entregue a DECISÃO recomendada em uma linha, os critérios usados, o que cada opção perdia e em que ' +
      'cenário a recomendação mudaria.',
  },
  {
    id: 'brainstorm',
    name: 'Brainstorm',
    description: 'Gera muitas ideias, cruza umas com as outras e separa as que valem teste.',
    rounds: 2,
    order: 'random',
    roles: ['redator', 'especialista', 'advogado-do-diabo'],
    synthesis:
      'Agrupe as ideias por tema, marque as 3 mais promissoras com uma linha de por que, e diga qual testar primeiro ' +
      'e como saber em uma semana se funcionou.',
  },
]

export function templateFor(id: string): GroupTemplate | undefined {
  return GROUP_TEMPLATES.find((template) => template.id === id)
}

function rolePrompt(roleId: string): string | undefined {
  return ROLE_PRESETS.find((role) => role.id === roleId)?.prompt
}

/** Session fields a template sets; applied by the store when the user picks one. */
export interface GroupTemplatePatch {
  rounds: number
  order: SpeakingOrder
  synthesisPrompt: string
  participants: Participant[]
}

export function groupTemplatePatch(session: Session, template: GroupTemplate): GroupTemplatePatch {
  const participants = session.participants.map((participant, index) => {
    const roleId = template.roles[index % template.roles.length]
    const prompt = rolePrompt(roleId)
    return prompt ? { ...participant, systemPrompt: prompt } : participant
  })
  return {
    rounds: template.rounds,
    order: template.order,
    synthesisPrompt: template.synthesis,
    participants,
  }
}
