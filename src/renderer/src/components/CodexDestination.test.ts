import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('CodexDestination UI encoding', () => {
  it('keeps Portuguese interface copy in UTF-8', () => {
    const source = readFileSync(new URL('./CodexDestination.tsx', import.meta.url), 'utf8')
    expect(source).toContain('Configuração original restaurada.')
    expect(source).toContain('Instalação')
    expect(source).toContain('Buscar provedor de inferência')
    expect(source).toContain('Consultando ou atualizando…')
    expect(source).not.toMatch(/[ÃÂâ�]/u)
  })
})
