import { describe, expect, it } from 'vitest'
import { redactSecrets, sanitizeExternal } from './redact'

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
})
