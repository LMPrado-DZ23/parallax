import { describe, expect, it } from 'vitest'
import { groupSettings, layerSystem } from './jobs'
import { systemPromptFor } from '../renderer/src/lib/prompt'
import type { Participant, Session } from '../renderer/src/lib/types'

const participant: Participant = {
  id: 'p0',
  providerId: 'demo',
  modelId: 'demo-concise',
  name: 'Modelo A',
  color: '#888',
  systemPrompt: 'PERSONA'
}

function session(): Session {
  return {
    id: 's1',
    title: 'MCP',
    kind: 'group',
    participants: [participant],
    messages: [],
    systemPrompt: 'CONVERSA',
    createdAt: 1,
    updatedAt: 1
  }
}

describe('MCP master instruction', () => {
  it('layerSystem põe a mestre antes da instrução do pedido', () => {
    expect(layerSystem('MESTRE', 'PEDIDO')).toBe('MESTRE\n\nPEDIDO')
    expect(layerSystem('', 'PEDIDO')).toBe('PEDIDO')
    expect(layerSystem(undefined, undefined)).toBeUndefined()
  })

  it('o grupo do MCP soma mestre, conversa e persona na mesma ordem do app', () => {
    const settings = groupSettings('MESTRE')
    const prompt = systemPromptFor(session(), participant, settings)!
    const master = prompt.indexOf('MESTRE')
    const conversation = prompt.indexOf('CONVERSA')
    const persona = prompt.indexOf('PERSONA')
    expect(master).toBeGreaterThanOrEqual(0)
    expect(conversation).toBeGreaterThan(master)
    expect(persona).toBeGreaterThan(conversation)
  })

  it('sem mestre, o caminho MCP não injeta texto vazio', () => {
    const prompt = systemPromptFor(session(), participant, groupSettings())!
    expect(prompt).not.toContain('MESTRE')
    expect(prompt).toContain('CONVERSA')
  })
})
