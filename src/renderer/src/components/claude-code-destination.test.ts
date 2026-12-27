import { describe, expect, it, vi } from 'vitest'
import { changeClaudeCode, claudeCodeTargetLabel, findClaudeCodeTarget, type ClaudeCodeApi } from './claude-code-destination'

const target = { id: 'claude_code', installed: true, connected: false, gateway_running: false }

function makeApi(): ClaudeCodeApi {
  return {
    desktopTargets: vi.fn().mockResolvedValue([target]),
    connectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
    disconnectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
  }
}

describe('Claude Code destination', () => {
  it('selects only a unique valid Claude Code target', () => {
    expect(findClaudeCodeTarget([null, { ...target, id: 'codex' }, target])).toEqual(target)
    expect(findClaudeCodeTarget([{ ...target, installed: 'true' }])).toBeUndefined()
    expect(findClaudeCodeTarget([target, target])).toBeUndefined()
  })

  it('distinguishes installation from gateway configuration and availability', () => {
    const valid = { ...target, id: 'claude_code' as const }
    expect(claudeCodeTargetLabel(valid)).toContain('perfil não conectado')
    expect(claudeCodeTargetLabel({ ...valid, connected: true })).toContain('gateway parado')
    expect(claudeCodeTargetLabel({ ...valid, connected: true, gateway_running: true })).toContain('gateway ativo')
    expect(claudeCodeTargetLabel({ ...valid, installed: false })).toContain('não encontrada')
    expect(claudeCodeTargetLabel({ ...valid, installed: null })).toContain('não detectada')
    expect(claudeCodeTargetLabel(undefined)).toContain('não disponível')
  })

  it('confirms connection and restoration only after observing the requested state', async () => {
    const api = makeApi()
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true }])
    expect((await changeClaudeCode(api, 'connect')).outcome).toBe('confirmed')
    expect(api.connectDesktopTarget).toHaveBeenCalledExactlyOnceWith('claude_code')
    vi.mocked(api.desktopTargets).mockResolvedValue([target])
    expect((await changeClaudeCode(api, 'disconnect')).outcome).toBe('confirmed')
    expect(api.disconnectDesktopTarget).toHaveBeenCalledExactlyOnceWith('claude_code')
  })

  it('does not repeat a cancelled or uncertain write', async () => {
    const api = makeApi()
    vi.mocked(api.connectDesktopTarget).mockResolvedValue({ ok: false, canceled: true })
    expect((await changeClaudeCode(api, 'connect')).outcome).toBe('cancelled')
    expect(api.connectDesktopTarget).toHaveBeenCalledOnce()
    vi.mocked(api.disconnectDesktopTarget).mockRejectedValue(new Error('ack lost'))
    vi.mocked(api.desktopTargets).mockResolvedValue([target])
    expect((await changeClaudeCode(api, 'disconnect')).outcome).toBe('uncertain')
    expect(api.disconnectDesktopTarget).toHaveBeenCalledOnce()
  })

  it('keeps failed or contradictory state reads unconfirmed', async () => {
    const api = makeApi()
    expect((await changeClaudeCode(api, 'connect')).outcome).toBe('uncertain')
    vi.mocked(api.desktopTargets).mockRejectedValue(new Error('unavailable'))
    expect(await changeClaudeCode(api, 'connect')).toEqual({ target: undefined, outcome: 'uncertain' })
  })
})
