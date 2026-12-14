import { describe, expect, it } from 'vitest'
import { createRedactingEmitter, redactSecrets, sanitizeExternal } from './redact'

describe('redactSecrets', () => {
  it('esconde chaves e tokens em forma de credencial', () => {
    const cases = [
      'erro: sk-or-v1-abcdef0123456789 inválido',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop',
      'api_key=sk-ant-abcdefghijklmnopqrst',
      'refresh_token: "1//0gabcdefghijklmnop"',
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
    ]
    for (const text of cases) {
      const redacted = redactSecrets(text)
      expect(redacted).toContain('[redacted]')
      expect(redacted).not.toMatch(/sk-or-v1-|eyJhbGci|sk-ant-|1\/\/0g|ghp_/)
    }
  })

  it('não estraga texto normal', () => {
    expect(redactSecrets('O modelo não está logado. Rode claude auth login.')).toBe(
      'O modelo não está logado. Rode claude auth login.'
    )
  })

  it('sanitizeExternal corta e redige ao mesmo tempo', () => {
    const long = `x${'a'.repeat(400)} sk-or-v1-abcdef0123456789`
    const out = sanitizeExternal(long, 50)
    expect(out.length).toBe(50)
    expect(out).not.toContain('sk-or-v1-')
  })

  it('não corrompe palavras comuns que terminam em sk-', () => {
    const text = 'task-orchestration risk-management-system disk-formatting-guide mask-generation-model flask-application-factory'
    expect(redactSecrets(text)).toBe(text)
  })

  it('não trata "Bearer authentication" como token', () => {
    expect(redactSecrets('Use Bearer authentication on the API.')).toBe('Use Bearer authentication on the API.')
  })

  it('segredo partido entre dois chunks é redigido inteiro', () => {
    const parts: string[] = []
    const emitter = createRedactingEmitter((text) => parts.push(text))
    emitter.push('texto antes sk-or-v1-abc')
    emitter.push('def0123456789 e depois')
    emitter.flush()
    expect(parts.join('')).toContain('[redacted]')
    expect(parts.join('')).not.toContain('def0123456789')
    expect(parts.join('')).toContain('texto antes')
  })

  it('não altera atribuições de código comuns', () => {
    const lines = [
      'const apiKey = process.env.OPENAI_API_KEY',
      'const apiKey = getKey()',
      'api_key: process.env.API_KEY',
      'const token = refreshToken()'
    ]
    for (const line of lines) expect(redactSecrets(line)).toBe(line)
  })

  it('redige literal citado atribuído a nome de credencial', () => {
    expect(redactSecrets('password: "hunter2hunter2"')).toBe('password: [redacted]')
  })

  it('segredo longo (>48) num único delta não vaza sufixo', () => {
    const key = `sk-or-v1-${'A'.repeat(60)}abcdefghijklmnopqrstuvwxyz0123456789`
    const parts: string[] = []
    const emitter = createRedactingEmitter((text) => parts.push(text))
    emitter.push(`antes ${key} depois`)
    emitter.flush()
    const out = parts.join('')
    expect(out).toContain('[redacted]')
    expect(out).not.toContain('abcdefghijklmnopqrstuvwxyz')
    expect(out).not.toContain('A'.repeat(20))
  })
})
