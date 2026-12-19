import { describe, expect, it } from 'vitest'
import type { HttpRequest } from '../shared/bridge'
import { authForProvider } from '../renderer/src/lib/providers/auth'
import type { ProviderConfig } from '../renderer/src/lib/types'
import { ChatGPTAuth } from './chatgpt'
import { KeyStore, prepareUpstream } from './backend'
import type { OAuthConnections } from './oauth'

describe('duplicated provider OAuth connector binding', () => {
  it('resolves Gemini OAuth by preset id instead of the duplicate runtime id', async () => {
    const provider: ProviderConfig = {
      id: 'gemini-246ad7e8',
      name: 'Google Gemini (cópia)',
      kind: 'openai',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      enabled: true,
      requiresKey: true,
      models: [],
      presetId: 'gemini',
      oauth: true,
    }
    const requested: Array<{ providerId: string; url: URL }> = []
    const auth = authForProvider(provider)
    const oauth = {
      credentials: async (providerId: string, url: URL) => {
        requested.push({ providerId, url })
        if (providerId !== 'gemini') throw new Error(`Provedor sem conector OAuth: ${providerId}`)
        return { header: 'authorization', value: 'Bearer test-token' }
      },
    } as unknown as OAuthConnections
    const keys = {} as KeyStore
    const chatgpt = {} as ChatGPTAuth
    const request: HttpRequest = {
      id: 'oauth-duplicate-provider',
      url: `${provider.baseUrl}/chat/completions`,
      method: 'POST',
      headers: {},
      auth,
    }

    const prepared = await prepareUpstream(request, keys, chatgpt, oauth)

    expect(requested).toEqual([{
      providerId: 'gemini',
      url: new URL(`${provider.baseUrl}/chat/completions`),
    }])
    expect(prepared.init.headers.authorization).toBe('Bearer test-token')
  })
})
