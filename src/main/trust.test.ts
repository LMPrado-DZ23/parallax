import { describe, expect, it } from 'vitest'
import { isTrustedRendererUrl } from './trust'

const ENTRY = 'C:\\app\\resources\\app.asar\\dist\\renderer\\index.html'
const ENTRY_FILE = 'file:///C:/app/resources/app.asar/dist/renderer/index.html'

describe('isTrustedRendererUrl', () => {
  it('aceita exatamente o index.html empacotado', () => {
    expect(isTrustedRendererUrl(ENTRY_FILE, undefined, ENTRY)).toBe(true)
  })

  it('recusa outra página file:// e origens remotas', () => {
    expect(isTrustedRendererUrl('file:///C:/Users/x/evil.html', undefined, ENTRY)).toBe(false)
    expect(isTrustedRendererUrl('https://evil.example/index.html', undefined, ENTRY)).toBe(false)
    expect(isTrustedRendererUrl('file:///C:/app/resources/app.asar/dist/renderer/other.html', undefined, ENTRY)).toBe(false)
    expect(isTrustedRendererUrl('não é url', undefined, ENTRY)).toBe(false)
  })

  it('em dev compara a origem exata, não o prefixo', () => {
    const dev = 'http://localhost:5173'
    expect(isTrustedRendererUrl('http://localhost:5173/', dev, ENTRY)).toBe(true)
    expect(isTrustedRendererUrl('http://localhost:5173.evil.example/', dev, ENTRY)).toBe(false)
    expect(isTrustedRendererUrl('http://localhost:51730/', dev, ENTRY)).toBe(false)
  })

  it('sem devServerUrl (empacotado) uma origem http é sempre recusada', () => {
    expect(isTrustedRendererUrl('http://localhost:5173/', undefined, ENTRY)).toBe(false)
  })
})
