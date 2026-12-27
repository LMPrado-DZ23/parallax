import { describe, expect, it } from 'vitest'
import { needsReplacementCredential } from './bridge-provider-edit'

describe('saved provider credential origin', () => {
  it.each(['api_key', 'cookie'])('requires a replacement for a changed %s origin', (auth) => {
    expect(needsReplacementCredential(auth, 'https://api.example.com/v1', 'https://other.example.com/v1', '')).toBe(true)
    expect(needsReplacementCredential(auth, 'https://api.example.com/v1', 'http://api.example.com/v1', '  ')).toBe(true)
    expect(needsReplacementCredential(auth, 'https://api.example.com/v1', 'https://api.example.com:8443/v1', '')).toBe(true)
    expect(needsReplacementCredential(auth, 'https://api.example.com/v1', 'https://other.example.com/v1', 'replacement')).toBe(false)
  })

  it('allows path changes and equivalent default ports on the same origin', () => {
    expect(needsReplacementCredential('api_key', 'https://api.example.com/v1', 'https://api.example.com:443/v2', '')).toBe(false)
  })

  it('fails closed for invalid URLs when a saved credential could be reused', () => {
    expect(needsReplacementCredential('cookie', 'https://api.example.com', 'invalid', '')).toBe(true)
    expect(needsReplacementCredential('api_key', '', 'https://api.example.com', '')).toBe(true)
  })

  it('leaves OAuth session handling to the OAuth flow', () => {
    expect(needsReplacementCredential('oauth', 'https://a.example', 'https://b.example', '')).toBe(false)
  })
})
