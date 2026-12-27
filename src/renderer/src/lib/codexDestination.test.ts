import { describe, expect, it, vi } from 'vitest'
import { findCodexTarget, restoreCodexDesktop, codexInferenceProviders } from './codexDestination'
import type { ProviderConfig } from './types'

const provider = (kind: ProviderConfig['kind']): ProviderConfig => ({
  id: kind, name: kind, kind, baseUrl: '', enabled: true, requiresKey: false, models: [],
})

describe('destino Codex Desktop', () => {
  const target = { id: 'codex', connected: false, configured: true, diagnostic: 'unverified' }
  it('rejects ambiguous or connected desktop states', () => {
    expect(findCodexTarget([target])).toEqual({ configured: true, diagnostic: target.diagnostic })
    expect(findCodexTarget([target, target])).toBeUndefined()
    expect(findCodexTarget([{ ...target, connected: true }])).toBeUndefined()
    expect(findCodexTarget([])).toBeUndefined()
  })

  it('confirms restoration only after reading state', async () => {
    const api = { disconnectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
      desktopTargets: vi.fn().mockResolvedValue([{ ...target, configured: false }]) }
    expect((await restoreCodexDesktop(api)).outcome).toBe('confirmed')
    expect(api.disconnectDesktopTarget).toHaveBeenCalledExactlyOnceWith('codex')
    api.disconnectDesktopTarget.mockRejectedValue(new Error('ack lost'))
    expect((await restoreCodexDesktop(api)).outcome).toBe('uncertain')
  })

  it('separa rotas de inferência de outros provedores', () => {
    const providers = [provider('claude-code'), provider('chatgpt'), provider('openai'), provider('demo')]
    expect(codexInferenceProviders(providers)).toEqual([providers[1], providers[2]])
    expect(codexInferenceProviders([])).toEqual([])
  })
})
