import { describe, expect, it, vi } from 'vitest'
import { saveProviderResult } from './save-provider-result'

describe('provider result persistence', () => {
  it('does not attribute a synthesis to the currently selected mission', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true })
    await saveProviderResult(call, '{"verdict":"review"}', 'unrelated-mission', 'synthesis')
    expect(call).toHaveBeenCalledWith('results_save', 'review-synthesis', 'Síntese de pareceres', '{"verdict":"review"}')
  })

  it('preserves the mission association for runtime results', async () => {
    const call = vi.fn().mockResolvedValue({ ok: true })
    await saveProviderResult(call, 'result', 'mission-1')
    expect(call).toHaveBeenCalledWith('results_save', 'mission-1', 'Parallax runtime', 'result')
  })

  it('rejects cancelled and unsuccessful writes', async () => {
    await expect(saveProviderResult(vi.fn().mockResolvedValue({ ok: false, cancelled: true }), 'result', null, 'synthesis')).rejects.toThrow('cancelado')
    await expect(saveProviderResult(vi.fn().mockResolvedValue({ ok: false, error: 'disabled' }), 'result')).rejects.toThrow('Ative o armazenamento')
    await expect(saveProviderResult(vi.fn().mockResolvedValue(null), 'result')).rejects.toThrow('Falha ao guardar')
  })
})
