import { describe, expect, it } from 'vitest'
import { GROUP_TEMPLATES, groupTemplatePatch, templateFor } from './groupTemplates'
import { ROLE_PRESETS } from './roles'
import type { Participant, Session } from './types'

function participant(index: number): Participant {
  return {
    id: `p${index}`,
    providerId: 'demo',
    modelId: 'demo-concise',
    name: `Modelo ${index + 1}`,
    color: '#888888'
  }
}

function group(count: number): Session {
  return {
    id: 's1',
    title: 'Grupo',
    kind: 'group',
    participants: Array.from({ length: count }, (_, index) => participant(index)),
    messages: [],
    createdAt: 1,
    updatedAt: 1
  }
}

describe('groupTemplates', () => {
  it('tem os objetivos pedidos, com e sem "melhor de cada"', () => {
    const names = GROUP_TEMPLATES.map((template) => template.name)
    expect(names).toEqual(
      expect.arrayContaining(['Criar prompt', 'Revisar texto', 'Decidir entre opções', 'Brainstorm'])
    )
    expect(names).toEqual(expect.arrayContaining(['Construir prompt', 'Plano completo de projeto']))
    expect(templateFor('criar-prompt')?.rounds).toBe(2)
    expect(templateFor('plano-projeto')?.rounds).toBe(3)
    expect(templateFor('plano-projeto')?.bestOfEach).toBe(true)
    expect(templateFor('revisar-texto')?.bestOfEach).toBeUndefined()
    expect(templateFor('nao-existe')).toBeUndefined()
  })

  it('aplica papéis, rodadas, ordem e instrução de síntese', () => {
    const template = templateFor('criar-prompt')!
    const patch = groupTemplatePatch(group(3), template)
    expect(patch.rounds).toBe(2)
    expect(patch.order).toBe('sequential')
    expect(patch.synthesisPrompt).toContain('PROMPT FINAL')
    expect(patch.participants.map((p) => p.systemPrompt)).toEqual([
      ROLE_PRESETS.find((r) => r.id === 'redator')!.prompt,
      ROLE_PRESETS.find((r) => r.id === 'critico')!.prompt,
      ROLE_PRESETS.find((r) => r.id === 'especialista')!.prompt
    ])
  })

  it('recicla os papéis quando há mais assentos que papéis', () => {
    const patch = groupTemplatePatch(group(5), templateFor('brainstorm')!)
    expect(patch.participants).toHaveLength(5)
    expect(patch.participants[3].systemPrompt).toBe(patch.participants[0].systemPrompt)
  })

  it('não inventa papel quando o modelo não tem assento', () => {
    const session = { ...group(1), participants: [{ ...participant(0), systemPrompt: 'meu papel' }] }
    const patch = groupTemplatePatch(session, templateFor('decidir')!)
    // O primeiro papel do template é especialista e sobrescreve a persona escolhida.
    expect(patch.participants[0].systemPrompt).toContain('Especialista')
  })

  it('marca a instrução de "melhor de cada" só nos modelos que pedem', () => {
    expect(groupTemplatePatch(group(3), templateFor('plano-projeto')!).finalRoundInstruction).toContain('melhor contribuição')
    expect(groupTemplatePatch(group(3), templateFor('criar-prompt')!).finalRoundInstruction).toBeUndefined()
  })
})
