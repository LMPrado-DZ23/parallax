import { describe, expect, it } from 'vitest'
import { authForProvider } from './auth'
import type { ProviderConfig } from '../types'

function provider(overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    id: 'gemini-246ad7e8',
    name: 'Google Gemini (cópia)',
    kind: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    enabled: true,
    requiresKey: true,
    models: [],
    presetId: 'gemini',
    oauth: true,
    ...overrides,
  }
}

describe('OpenAI compatible provider authentication', () => {
  it('routes duplicated OAuth providers through their registered connector preset', () => {
    expect(authForProvider(provider())).toEqual({
      providerId: 'gemini',
      header: 'authorization',
      prefix: 'Bearer ',
      source: 'oauth',
    })
  })

  it('keeps API key storage scoped to the duplicated provider id', () => {
    expect(authForProvider(provider({ oauth: false }))).toEqual({
      providerId: 'gemini-246ad7e8',
      header: 'authorization',
      prefix: 'Bearer ',
    })
  })

  it('keeps the internal Provider Bridge credential bound to its own provider id', () => {
    expect(authForProvider(provider({
      id: 'gateway-1234',
      presetId: 'ai-bridge-gateway',
      oauth: false,
      requiresKey: false,
    }))).toEqual({
      providerId: 'gateway-1234',
      header: 'authorization',
      prefix: 'Bearer ',
      source: 'providerBridge',
    })
  })
})
