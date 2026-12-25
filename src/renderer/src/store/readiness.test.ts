import { describe, expect, it, vi } from 'vitest'
import { providerProblem, providerReady } from '../store'
import type { ProviderConfig, Settings } from '../lib/types'

// Readiness here exercises the real web platform even when another file ran
// with a desktop mock in the same worker.
vi.hoisted(()=>{vi.doUnmock('../lib/platform');vi.resetModules()})

const settings = {
  group: { rounds: 1, order: 'sequential', announceRoster: false },
  features: { splitView: true, broadcast: true, compare: true, groupChat: true, demoProvider: false }
} as unknown as Settings

function state(overrides: Record<string, unknown> = {}) {
  return { settings, savedKeys: {}, chatgptAccounts: {}, ...overrides } as never
}

const provider: ProviderConfig = {
  id: 'openrouter',
  name: 'OpenRouter',
  kind: 'openai',
  baseUrl: 'https://openrouter.ai/api/v1',
  enabled: true,
  requiresKey: true,
  models: []
}

describe('prontidão do provedor com conta OAuth', () => {
  it('sem chave e sem OAuth continua bloqueado', () => {
    expect(providerProblem(state(), provider)).toMatch(/chave de API/)
    expect(providerReady(state(), provider)).toBe(false)
  })

  it('com OAuth conectado deixa de exigir chave', () => {
    const connected = { ...provider, oauth: true }
    expect(providerProblem(state(), connected)).toBeNull()
    expect(providerReady(state(), connected)).toBe(true)
  })

  it('chave manual continua valendo como alternativa', () => {
    expect(providerProblem(state({ savedKeys: { openrouter: { providerId: 'openrouter', origin: 'https://openrouter.ai', encrypted: true } } }), provider)).toBeNull()
  })

  it('OAuth não contorna o provedor desligado', () => {
    expect(providerProblem(state(), { ...provider, oauth: true, enabled: false })).toMatch(/desligado/)
  })

  it('Claude Code exige o aplicativo desktop e não pede chave', () => {
    const claude = {
      ...provider,
      id: 'claude-code',
      name: 'Plano Claude',
      kind: 'claude-code' as const,
      baseUrl: '',
      requiresKey: false
    }
    // Nos testes não há ponte (runtime web): o provedor fica indisponível, sem exigir chave.
    expect(providerProblem(state(), claude)).toMatch(/aplicativo desktop/)
    expect(providerProblem(state(), claude)).not.toMatch(/chave de API/)
  })
})

describe('prontidão de IA por CLI', () => {
  it('provedor de CLI nunca pede chave e, sem o app desktop, explica o motivo', async () => {
    const { cliProvider } = await import('../lib/providers/presets')
    const gemini = cliProvider({ id: 'gemini', name: 'Gemini CLI' })
    expect(gemini).toMatchObject({ id: 'cli-gemini', kind: 'cli-agent', cliId: 'gemini', requiresKey: false, enabled: true })
    expect(gemini.models).toEqual([{ id: 'default', label: 'Gemini CLI · modelo padrão da CLI' }])
    expect(providerProblem(state(), gemini)).toMatch(/aplicativo desktop/)
    expect(providerProblem(state(), gemini)).not.toMatch(/chave de API/)
  })
})

describe('nome do participante ao trocar de modelo', () => {
  it('nome automático acompanha o modelo novo; nome digitado fica', async () => {
    const { nameAfterModelChange } = await import('../store')
    expect(nameAfterModelChange('GPT-6.3-Astra', 'GPT-6.3-Astra', 'Qwen Code · modelo padrão da CLI')).toBe('Qwen Code · modelo padrão da CLI')
    expect(nameAfterModelChange('Revisor', 'GPT-6.3-Astra', 'Qwen Code')).toBe('Revisor')
    expect(nameAfterModelChange('  ', 'X', 'Y')).toBe('Y')
    // Never two seats with the same name (and @handle).
    expect(nameAfterModelChange('GPT', 'GPT', 'Qwen Code', ['Qwen Code'])).toBe('Qwen Code 2')
  })
})
