import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { KeyStore, prepareUpstream } from './backend'
import type { ChatGPTAuth, Sealed } from './chatgpt'
import type { OAuthConnections } from './oauth'
import type { HttpRequest } from '../shared/bridge'

const dirs: string[] = []
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'parallax-transport-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const seal = (plain: string): Sealed => ({ data: Buffer.from(plain).toString('base64'), encrypted: true })
const unseal = (sealed: Sealed) => Buffer.from(sealed.data, 'base64').toString('utf8')

const chatgpt = {
  apiOrigin: 'https://api.openai.com',
  accessToken: async () => 'token-do-chatgpt',
} as unknown as ChatGPTAuth

function oauthStub(calls: Array<{ providerId: string; url: string }>): OAuthConnections {
  return {
    credentials: async (providerId: string, url: URL) => {
      if (url.origin !== 'https://openrouter.ai') throw new Error('origem não permitida')
      calls.push({ providerId, url: url.href })
      return { header: 'authorization', value: 'Bearer sk-or-oauth' }
    },
  } as unknown as OAuthConnections
}

describe('prepareUpstream · conexão OAuth', () => {
  it('anexa a credencial da conta e não usa chave salva', async () => {
    const dir = await tempDir()
    const keys = new KeyStore(join(dir, 'keys.json'), seal, unseal)
    await keys.load()
    await keys.set('openrouter', 'chave-manual', 'https://openrouter.ai/api/v1')
    const calls: Array<{ providerId: string; url: string }> = []
    const request: HttpRequest = {
      id: 'r1',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"stream":true}',
      auth: { providerId: 'openrouter', header: 'authorization', prefix: 'Bearer ', source: 'oauth' },
    }

    const prepared = await prepareUpstream(request, keys, chatgpt, oauthStub(calls))
    expect(prepared.init.headers.authorization).toBe('Bearer sk-or-oauth')
    expect(prepared.init.headers.authorization).not.toContain('chave-manual')
    expect(calls).toEqual([{ providerId: 'openrouter', url: 'https://openrouter.ai/api/v1/chat/completions' }])
    // Cabeçalhos do renderer que não devem vazar.
    expect(prepared.init.headers.cookie).toBeUndefined()
    expect(prepared.init.headers.origin).toBeUndefined()
  })

  it('chave manual continua funcionando quando a origem é "key"', async () => {
    const dir = await tempDir()
    const keys = new KeyStore(join(dir, 'keys.json'), seal, unseal)
    await keys.load()
    await keys.set('openrouter', 'chave-manual', 'https://openrouter.ai/api/v1')
    const request: HttpRequest = {
      id: 'r2',
      url: 'https://openrouter.ai/api/v1/models',
      method: 'GET',
      headers: {},
      auth: { providerId: 'openrouter', header: 'authorization', prefix: 'Bearer ' },
    }
    const prepared = await prepareUpstream(request, keys, chatgpt, oauthStub([]))
    expect(prepared.init.headers.authorization).toBe('Bearer chave-manual')
  })

  it('falha explícita quando o processo não tem o motor OAuth', async () => {
    const dir = await tempDir()
    const keys = new KeyStore(join(dir, 'keys.json'), seal, unseal)
    await keys.load()
    const request: HttpRequest = {
      id: 'r3',
      url: 'https://openrouter.ai/api/v1/models',
      method: 'GET',
      headers: {},
      auth: { providerId: 'openrouter', header: 'authorization', source: 'oauth' },
    }
    await expect(prepareUpstream(request, keys, chatgpt)).rejects.toThrow(/OAuth não estão disponíveis/)
  })

  it('o conector recusa origem diferente da emitida', async () => {
    const dir = await tempDir()
    const keys = new KeyStore(join(dir, 'keys.json'), seal, unseal)
    await keys.load()
    const request: HttpRequest = {
      id: 'r4',
      url: 'https://evil.example/v1/chat/completions',
      method: 'POST',
      headers: {},
      auth: { providerId: 'openrouter', header: 'authorization', source: 'oauth' },
    }
    await expect(prepareUpstream(request, keys, chatgpt, oauthStub([]))).rejects.toThrow(/origem não permitida/)
  })
})
