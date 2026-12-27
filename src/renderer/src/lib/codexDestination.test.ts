import { describe, expect, it, vi } from 'vitest'
import { findCodexTarget, restoreCodexDesktop, codexInferenceProviders } from './codexDestination'
import type { ProviderConfig } from './types'

const provider = (kind: ProviderConfig['kind']): ProviderConfig => ({
  id: kind, name: kind, kind, baseUrl: '', enabled: true, requiresKey: false, models: [],
})

describe('destino Codex Desktop', () => {
  const target = { id: 'codex', connected: false, configured: true, diagnostic: 'unverified' }
  it('rejects ambiguous or connected desktop states', () => {
    expect(findCodexTarget([target])).toEqual({ configured: true, diagnostic: target.diagnostic, installed: undefined, profileFound: undefined })
    expect(findCodexTarget([target, target])).toBeUndefined()
    expect(findCodexTarget([{ ...target, connected: true }])).toBeUndefined()
    expect(findCodexTarget([])).toBeUndefined()
  })

  it('preserves detected installation and profile status without inferring a connection', () => {
    expect(findCodexTarget([{ ...target, installed: false, profile_found: true }])).toEqual({
      configured: true, diagnostic: 'unverified', installed: false, profileFound: true,
    })
    expect(findCodexTarget([{ ...target, installed: 'yes', profile_found: null }])?.installed).toBeUndefined()
  })

  it('confirms restoration only after reading state', async () => {
    const api = { disconnectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
      desktopTargets: vi.fn().mockResolvedValue([{ ...target, configured: false }]) }
    expect((await restoreCodexDesktop(api)).outcome).toBe('confirmed')
    expect(api.disconnectDesktopTarget).toHaveBeenCalledExactlyOnceWith('codex')
    api.disconnectDesktopTarget.mockRejectedValue(new Error('ack lost'))
    expect((await restoreCodexDesktop(api)).outcome).toBe('uncertain')
  })

  it('treats cancellation with changed or unreadable state as uncertain', async () => {
    const api = { disconnectDesktopTarget: vi.fn().mockResolvedValue({ ok: false, canceled: true }),
      desktopTargets: vi.fn().mockResolvedValue([target]) }
    expect((await restoreCodexDesktop(api)).outcome).toBe('cancelled')
    api.desktopTargets.mockResolvedValue([{ ...target, configured: false }])
    expect((await restoreCodexDesktop(api)).outcome).toBe('uncertain')
    api.desktopTargets.mockRejectedValue(new Error('offline'))
    expect((await restoreCodexDesktop(api)).outcome).toBe('uncertain')
  })

  it('separa rotas de inferÃªncia de outros provedores', () => {
    const providers = [provider('claude-code'), provider('chatgpt'), provider('openai'), provider('demo')]
    expect(codexInferenceProviders(providers)).toEqual([providers[1], providers[2]])
    expect(codexInferenceProviders([])).toEqual([])
  })

  it('busca por nome ou tipo sem incluir outros destinos', () => {
    const providers = [
      { ...provider('openai'), name: 'Equipe Principal' },
      provider('chatgpt'),
      { ...provider('demo'), name: 'Equipe de teste' },
    ]
    expect(codexInferenceProviders(providers, '  EQUIPE  ')).toEqual([providers[0]])
    expect(codexInferenceProviders(providers, 'ChatGPT')).toEqual([providers[1]])
    expect(codexInferenceProviders(providers, 'inexistente')).toEqual([])
    expect(codexInferenceProviders(providers, '   ')).toEqual(providers.slice(0, 2))
  })
})
