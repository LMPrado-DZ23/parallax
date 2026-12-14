// Credential sealing. The rule is simple: without the OS encryption provider
// the app refuses to store secrets rather than writing them in base64.
import type { Sealed } from './chatgpt'

export interface SecureStorage {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
}

export const SECURE_STORAGE_UNAVAILABLE =
  'Armazenamento seguro indisponível nesta máquina (sem chaveiro do sistema): o Parallax não grava credenciais sem criptografia.'

export function sealWith(storage: SecureStorage, plain: string): Sealed {
  if (!storage.isEncryptionAvailable()) throw new Error(SECURE_STORAGE_UNAVAILABLE)
  return { data: storage.encryptString(plain).toString('base64'), encrypted: true }
}

export function unsealWith(storage: SecureStorage, stored: Sealed): string {
  const buf = Buffer.from(stored.data, 'base64')
  // Records written by older versions may be plaintext; reading them is allowed.
  if (!stored.encrypted) return buf.toString('utf8')
  if (!storage.isEncryptionAvailable()) throw new Error(SECURE_STORAGE_UNAVAILABLE)
  return storage.decryptString(buf)
}
