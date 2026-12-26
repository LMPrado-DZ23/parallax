import { describe, expect, it } from 'vitest'
import { claudeCodeTargetLabel, findClaudeCodeTarget } from './claude-code-destination'

describe('Claude Code destination', () => {
  it('selects only a valid Claude Code gateway target', () => {
    const target = { id: 'claude_code', installed: true, connected: false, gateway_running: false }
    expect(findClaudeCodeTarget([null, { ...target, id: 'codex' }, { id: 'claude_code' }, target])).toEqual(target)
    expect(findClaudeCodeTarget([{ ...target, installed: 'true' }])).toBeUndefined()
  })

  it('distinguishes installation from gateway configuration and availability', () => {
    const target = { id: 'claude_code' as const, installed: true, connected: false, gateway_running: false }
    expect(claudeCodeTargetLabel(target)).toContain('perfil não conectado')
    expect(claudeCodeTargetLabel({ ...target, connected: true })).toContain('gateway parado')
    expect(claudeCodeTargetLabel({ ...target, connected: true, gateway_running: true })).toContain('gateway ativo')
    expect(claudeCodeTargetLabel({ ...target, installed: false })).toContain('não encontrada')
    expect(claudeCodeTargetLabel({ ...target, installed: null })).toContain('não detectada')
    expect(claudeCodeTargetLabel(undefined)).toContain('não disponível')
  })
})
