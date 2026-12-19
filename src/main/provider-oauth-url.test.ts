import { describe, expect, it } from 'vitest'
import { validateProviderAuthorizeUrl } from './provider-oauth-url'

const valid = 'https://auth.openai.com/oauth/authorize?client_id=test&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&response_type=code&state=opaque&code_challenge=challenge&code_challenge_method=S256'

describe('OAuth authorize URL policy', () => {
  it('accepts the configured provider endpoint with localhost callback and PKCE S256', () => {
    expect(validateProviderAuthorizeUrl('codex', valid)).toBe(valid)
  })

  it.each([
    ['wrong source', 'gemini', valid],
    ['HTTP endpoint', 'codex', valid.replace('https:', 'http:')],
    ['alternate port', 'codex', valid.replace('auth.openai.com/', 'auth.openai.com:444/')],
    ['foreign callback', 'codex', valid.replace('http%3A%2F%2Flocalhost%3A1455', 'https%3A%2F%2Fevil.example')],
    ['HTTPS localhost callback', 'codex', valid.replace('http%3A%2F%2Flocalhost', 'https%3A%2F%2Flocalhost')],
    ['missing PKCE', 'codex', valid.replace('&code_challenge=challenge&code_challenge_method=S256', '')],
    ['fragment', 'codex', `${valid}#token`],
  ])('rejects %s', (_case, source, url) => {
    expect(() => validateProviderAuthorizeUrl(source, url)).toThrow()
  })
})
