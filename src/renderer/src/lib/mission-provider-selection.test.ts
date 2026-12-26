import { describe, expect, it } from 'vitest'
import { MISSION_PROVIDER_IDS, selectMissionProvider } from './mission-provider-selection'
import type { ProviderConfig } from './types'

const configured = (overrides: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'openai', name: 'OpenAI', kind: 'openai', enabled: true, requiresKey: true,
  baseUrl: 'https://custom.example/v1', models: [{id: 'hidden', hidden: true}, {id: 'visible'}], ...overrides,
})

describe('mission provider selection', () => {
  it('uses the selected preset instead of retaining the previous destination', () => {
    expect(selectMissionProvider('groq', [configured()])).toMatchObject({
      providerId: 'groq', baseURL: 'https://api.groq.com/openai/v1', model: '', authSource: 'key',
      inputPricePerMillionUsd: 0, outputPricePerMillionUsd: 0,
    })
  })

  it('uses the exact enabled provider configuration and visible model', () => {
    expect(selectMissionProvider('openai', [configured({oauth: true})])).toMatchObject({
      baseURL: 'https://custom.example/v1', model: 'visible', authSource: 'oauth',
    })
    expect(selectMissionProvider('openai', [configured({enabled: false})]).model).toBe('')
  })

  it('does not borrow another profile with the same preset or fabricate a Vertex project', () => {
    expect(selectMissionProvider('openai', [configured({id: 'custom', presetId: 'openai'})]).model).toBe('')
    expect(selectMissionProvider('gemini_vertex', []).baseURL).toBe('')
    expect(selectMissionProvider('anthropic', []).baseURL).toBe('https://api.anthropic.com/v1')
    expect(MISSION_PROVIDER_IDS.every(id => selectMissionProvider(id, []).providerId === id)).toBe(true)
    expect(() => selectMissionProvider('unknown', [])).toThrow()
  })
})
