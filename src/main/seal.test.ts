import { describe, expect, it } from 'vitest'
import { SECURE_STORAGE_UNAVAILABLE, sealWith, unsealWith, type SecureStorage } from './seal'
import type { Sealed } from './chatgpt'

function storage(available: boolean): SecureStorage {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, ''),
  }
}

describe('seal', () => {
  it('recusa gravar sem o chaveiro do sistema', () => {
    const plain: Sealed = { data: '', encrypted: true }
    expect(plain).toBeTruthy()
    expect(() => sealWith(storage(false), 'sk-segredo')).toThrow(SECURE_STORAGE_UNAVAILABLE)
  })

  it('guarda cifrado e lê de volta quando o chaveiro existe', () => {
    const s = storage(true)
    const sealed = sealWith(s, 'sk-segredo')
    expect(sealed.encrypted).toBe(true)
    expect(sealed.data).not.toContain('sk-segredo')
    expect(unsealWith(s, sealed)).toBe('sk-segredo')
  })

  it('lê registro legado em texto puro, mas não grava um novo', () => {
    const legacy: Sealed = { data: Buffer.from('valor-antigo', 'utf8').toString('base64'), encrypted: false }
    expect(unsealWith(storage(true), legacy)).toBe('valor-antigo')
    expect(unsealWith(storage(false), legacy)).toBe('valor-antigo')
  })

  it('não lê registro cifrado sem chaveiro', () => {
    const sealed = sealWith(storage(true), 'sk-segredo')
    expect(() => unsealWith(storage(false), sealed)).toThrow(SECURE_STORAGE_UNAVAILABLE)
  })
})
