import { describe, expect, it } from 'vitest'
import { codexDestinationState, codexInferenceProviders } from './codexDestination'
import type { ProviderConfig } from './types'

const provider = (kind: ProviderConfig['kind']): ProviderConfig => ({
  id: kind, name: kind, kind, baseUrl: '', enabled: true, requiresKey: false, models: [],
})

describe('destino Codex Desktop', () => {
  it('não declara conexão sem ponte desktop', () => {
    expect(codexDestinationState()).toEqual({ label: 'Integração desktop indisponível', canConnect: false })
  })

  it('separa rotas de inferência de outros provedores', () => {
    const providers = [provider('claude-code'), provider('chatgpt'), provider('openai'), provider('demo')]
    expect(codexInferenceProviders(providers)).toEqual([providers[1], providers[2]])
    expect(codexInferenceProviders([])).toEqual([])
  })
})
