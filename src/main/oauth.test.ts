import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OAuthConnections, type OAuthConnector } from './oauth'

const b64url = (buf: Buffer) => buf.toString('base64url')

const dirs: string[] = []
const servers: Server[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'parallax-oauth-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve))
  for (const dir of dirs.splice(0)) {
    // On Windows a handle from a just-finished write can outlive the await by a
    // few milliseconds and rm() throws ENOTEMPTY; retry briefly before failing.
    for (let attempt = 0; ; attempt++) {
      try {
        await rm(dir, { recursive: true, force: true })
        break
      } catch (err) {
        if (attempt >= 5) throw err
        await new Promise((resolve) => setTimeout(resolve, 60))
      }
    }
  }
})

interface Idp {
  base: string
  requests: Array<{ path: string; body: Record<string, string> }>
  server: Server
}

/** Fake identity provider: authorization page is never browsed, token endpoints are real. */
async function startIdp(tokenResponse: (body: Record<string, string>) => Record<string, unknown>): Promise<Idp> {
  const requests: Idp['requests'] = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
    })
    req.on('end', () => {
      const body = Object.fromEntries(new URLSearchParams(raw))
      if (req.url === '/auth/keys') {
        requests.push({ path: '/auth/keys', body: JSON.parse(raw || '{}') })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(tokenResponse(JSON.parse(raw || '{}'))))
        return
      }
      if (req.url === '/token') {
        requests.push({ path: '/token', body })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(tokenResponse(body)))
        return
      }
      if (req.url === '/api/v1/key') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: { usage: 1.25, limit: 10, label: 'Parallax' } }))
        return
      }
      res.writeHead(404)
      res.end()
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return { base: `http://127.0.0.1:${port}`, requests, server }
}

function makeConnections(
  dir: string,
  connectors: OAuthConnector[],
  openUrl: (url: string) => Promise<void>,
): OAuthConnections {
  return new OAuthConnections(
    {
      dataDir: dir,
      seal: (plain) => ({ data: Buffer.from(plain).toString('base64'), encrypted: true }),
      unseal: (sealed) => Buffer.from(sealed.data, 'base64').toString('utf8'),
      openUrl,
      fetch: fetch,
    },
    connectors,
  )
}

/** Opens the "browser": reads the authorization URL and calls the loopback callback. */
function browser(callback: (url: URL) => { code?: string; state?: string; error?: string }) {
  return async (authorizeUrl: string) => {
    const url = new URL(authorizeUrl)
    const redirect = url.searchParams.get('callback_url') ?? url.searchParams.get('redirect_uri')!
    const result = callback(url)
    const back = new URL(redirect)
    if (result.state) back.searchParams.set('state', result.state)
    if (result.code) back.searchParams.set('code', result.code)
    if (result.error) back.searchParams.set('error', result.error)
    await fetch(back.toString())
  }
}

describe('OAuthConnections · OpenRouter (PKCE sem client id)', () => {
  it('autoriza, troca o código por chave e guarda cifrado', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ key: 'sk-or-v1-teste' }))
    let seenChallenge = ''
    let seenVerifier = ''
    const connector: OAuthConnector = {
      id: 'openrouter',
      label: 'OpenRouter',
      flavour: 'openrouter',
      authorizationUrl: `${idp.base}/auth`,
      tokenUrl: `${idp.base}/auth/keys`,
      apiOrigin: idp.base,
    }
    const oauth = makeConnections(
      dir,
      [connector],
      browser((url) => {
        seenChallenge = url.searchParams.get('code_challenge') ?? ''
        return { code: 'code-123', state: url.searchParams.get('state') ?? undefined }
      }),
    )
    const result = await oauth.signIn('openrouter')
    expect(result.status).toBe('connected')

    const exchange = idp.requests.find((r) => r.path === '/auth/keys')
    expect(exchange?.body.code).toBe('code-123')
    seenVerifier = exchange?.body.code_verifier ?? ''
    expect(seenChallenge).not.toBe('')
    expect(b64url(createHash('sha256').update(seenVerifier).digest())).toBe(seenChallenge)

    const credential = await oauth.credentials('openrouter', new URL(`${idp.base}/api/v1/chat/completions`))
    expect(credential).toEqual({ header: 'authorization', value: 'Bearer sk-or-v1-teste' })

    const listed = oauth.list()[0]
    expect(listed.connected).toBe(true)
    expect(listed.ready).toBe(true)
    expect(listed.source).toContain('OAuth')

    // O saldo é lido em segundo plano (best effort), sem invalidar a conexão.
    for (let attempt = 0; attempt < 20 && oauth.list()[0].usage === undefined; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    expect(oauth.list()[0].usage).toBe(1.25)
    expect(oauth.list()[0].limit).toBe(10)
  })

  it('recusa credencial para outra origem', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ key: 'k' }))
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'openrouter',
          label: 'OpenRouter',
          flavour: 'openrouter',
          authorizationUrl: `${idp.base}/auth`,
          tokenUrl: `${idp.base}/auth/keys`,
          apiOrigin: idp.base,
        },
      ],
      browser((url) => ({ code: 'c', state: url.searchParams.get('state') ?? undefined })),
    )
    await oauth.signIn('openrouter')
    await expect(oauth.credentials('openrouter', new URL('https://evil.example/v1'))).rejects.toThrow(/só funciona com/)
  })

  it('rejeita callback com state diferente', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ key: 'k' }))
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'openrouter',
          label: 'OpenRouter',
          flavour: 'openrouter',
          authorizationUrl: `${idp.base}/auth`,
          tokenUrl: `${idp.base}/auth/keys`,
          apiOrigin: idp.base,
        },
      ],
      browser(() => ({ code: 'c', state: 'state-forjado' })),
    )
    const result = await oauth.signIn('openrouter')
    expect(result.status).toBe('error')
    expect(oauth.list()[0].connected).toBe(false)
  })

  it('trata recusa do usuário', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ key: 'k' }))
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'openrouter',
          label: 'OpenRouter',
          flavour: 'openrouter',
          authorizationUrl: `${idp.base}/auth`,
          tokenUrl: `${idp.base}/auth/keys`,
          apiOrigin: idp.base,
        },
      ],
      browser((url) => ({ error: 'access_denied', state: url.searchParams.get('state') ?? undefined })),
    )
    const result = await oauth.signIn('openrouter')
    expect(result.status).toBe('declined')
  })

  it('desconecta e apaga a credencial', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ key: 'k' }))
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'openrouter',
          label: 'OpenRouter',
          flavour: 'openrouter',
          authorizationUrl: `${idp.base}/auth`,
          tokenUrl: `${idp.base}/auth/keys`,
          apiOrigin: idp.base,
        },
      ],
      browser((url) => ({ code: 'c', state: url.searchParams.get('state') ?? undefined })),
    )
    await oauth.signIn('openrouter')
    const removed = await oauth.disconnect('openrouter')
    expect(oauth.list()[0].connected).toBe(false)
    // Sem management key não há como apagar a chave no OpenRouter: o app entrega o link exato.
    expect(removed.revoked).toBe(false)
    // No public per-key URL exists; the user is sent to the keys page.
    expect(removed.revokeUrl).toBe('https://openrouter.ai/settings/keys')
    await expect(oauth.credentials('openrouter', new URL(`${idp.base}/x`))).rejects.toThrow(/Conecte/)
  })

  it('401 do provedor marca a conexão como expirada e permite reconectar', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ key: 'sk-or-v1-teste' }))
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'openrouter',
          label: 'OpenRouter',
          flavour: 'openrouter',
          authorizationUrl: `${idp.base}/auth`,
          tokenUrl: `${idp.base}/auth/keys`,
          apiOrigin: idp.base,
        },
      ],
      browser((url) => ({ code: 'c', state: url.searchParams.get('state') ?? undefined })),
    )
    await oauth.signIn('openrouter')
    await oauth.markNeedsSignIn('openrouter', 'O provedor recusou a credencial (401).')

    const listed = oauth.list()[0]
    expect(listed.connected).toBe(false)
    expect(listed.needsSignIn).toBe(true)
    expect(listed.lastError).toContain('401')
    await expect(oauth.credentials('openrouter', new URL(`${idp.base}/x`))).rejects.toThrow(/Conecte/)

    const again = await oauth.signIn('openrouter')
    expect(again.status).toBe('connected')
    expect(oauth.list()[0].needsSignIn).toBe(false)
    expect(oauth.list()[0].connected).toBe(true)
  })
})

describe('OAuthConnections · Google Cloud via ADC', () => {
  const adcFile = (dir: string) => join(dir, 'application_default_credentials.json')

  it('conecta com authorized_user e usa Bearer na origem', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ access_token: 'ya29.teste', expires_in: 3600 }))
    const file = adcFile(dir)
    await writeFile(
      file,
      JSON.stringify({
        type: 'authorized_user',
        client_id: 'client-id.apps.googleusercontent.com',
        client_secret: 'segredo-do-adc',
        refresh_token: 'refresh-1',
        quota_project_id: 'meu-projeto'
      }),
    )
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'google-cloud',
          label: 'Google Cloud',
          flavour: 'adc',
          authorizationUrl: '',
          tokenUrl: `${idp.base}/token`,
          apiOrigin: idp.base,
          scopes: ['cloud-platform'],
          adcFile: file,
        },
      ],
      async () => {
        throw new Error('ADC não abre o navegador')
      },
    )

    const result = await oauth.signIn('google-cloud')
    expect(result.status).toBe('connected')
    expect(oauth.list()[0].account).toBe('meu-projeto')
    const credential = await oauth.credentials('google-cloud', new URL(`${idp.base}/v1beta/models`))
    expect(credential.value).toBe('Bearer ya29.teste')
    const request = idp.requests.find((r) => r.path === '/token')
    expect(request?.body.grant_type).toBe('refresh_token')
    expect(request?.body.client_id).toBe('client-id.apps.googleusercontent.com')
    expect(request?.body.refresh_token).toBe('refresh-1')
  })

  it('sem arquivo ADC explica o comando do gcloud', async () => {
    const dir = await tempDir()
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'google-cloud',
          label: 'Google Cloud',
          flavour: 'adc',
          authorizationUrl: '',
          tokenUrl: 'https://oauth2.googleapis.com/token',
          apiOrigin: 'https://generativelanguage.googleapis.com',
          adcFile: join(dir, 'nao-existe.json'),
        },
      ],
      async () => undefined,
    )
    const result = await oauth.signIn('google-cloud')
    expect(result.status).toBe('error')
    if (result.status === 'error') expect(result.message).toMatch(/gcloud auth application-default login/)
  })

  it('recusa service account como conexão de conta', async () => {
    const dir = await tempDir()
    const file = adcFile(dir)
    await writeFile(file, JSON.stringify({ type: 'service_account', project_id: 'x' }))
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'google-cloud',
          label: 'Google Cloud',
          flavour: 'adc',
          authorizationUrl: '',
          tokenUrl: 'https://oauth2.googleapis.com/token',
          apiOrigin: 'https://generativelanguage.googleapis.com',
          adcFile: file,
        },
      ],
      async () => undefined,
    )
    const result = await oauth.signIn('google-cloud')
    expect(result.status).toBe('error')
    if (result.status === 'error') expect(result.message).toMatch(/service account/)
  })

  it('renova relendo o arquivo quando o token expira', async () => {
    const dir = await tempDir()
    let calls = 0
    const idp = await startIdp(() => {
      calls += 1
      return { access_token: `ya29.${calls}`, expires_in: 1 }
    })
    const file = adcFile(dir)
    await writeFile(
      file,
      JSON.stringify({ type: 'authorized_user', client_id: 'c', client_secret: 's', refresh_token: 'r' }),
    )
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'google-cloud',
          label: 'Google Cloud',
          flavour: 'adc',
          authorizationUrl: '',
          tokenUrl: `${idp.base}/token`,
          apiOrigin: idp.base,
          adcFile: file,
        },
      ],
      async () => undefined,
    )
    await oauth.signIn('google-cloud')
    const url = new URL(`${idp.base}/v1beta/models`)
    const [a, b] = await Promise.all([oauth.credentials('google-cloud', url), oauth.credentials('google-cloud', url)])
    expect(a.value).toBe('Bearer ya29.2')
    expect(b.value).toBe('Bearer ya29.2')
    expect(calls).toBe(2)
  })

  it('avisa quando a conta conectada é diferente da anterior', async () => {
    const dir = await tempDir()
    const idp = await startIdp(() => ({ access_token: 'ya29.x', expires_in: 3600 }))
    const file = adcFile(dir)
    const write = (project: string) =>
      writeFile(
        file,
        JSON.stringify({ type: 'authorized_user', client_id: 'c', client_secret: 's', refresh_token: 'r', quota_project_id: project }),
      )
    const connectors = [
      {
        id: 'gemini',
        label: 'Google Cloud',
        flavour: 'adc' as const,
        authorizationUrl: '',
        tokenUrl: `${idp.base}/token`,
        apiOrigin: idp.base,
        adcFile: file,
      },
    ]
    const oauth = makeConnections(dir, connectors, async () => undefined)

    await write('projeto-a')
    const first = await oauth.signIn('gemini')
    expect(first.status).toBe('connected')
    if (first.status === 'connected') expect(first.switchedFrom).toBeUndefined()

    await write('projeto-b')
    const second = await oauth.signIn('gemini')
    expect(second.status).toBe('connected')
    if (second.status === 'connected') {
      expect(second.switchedFrom).toBe('projeto-a')
      expect(second.info.account).toBe('projeto-b')
    }
  })
})

describe('OAuthConnections · OIDC', () => {
  it('conector sem client id fica bloqueado e não abre o navegador', async () => {
    const dir = await tempDir()
    let opened = false
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'huggingface',
          label: 'Hugging Face',
          flavour: 'oidc',
          authorizationUrl: 'https://example.test/auth',
          tokenUrl: 'https://example.test/token',
          apiOrigin: 'https://example.test',
          scopes: ['inference-api'],
        },
      ],
      async () => {
        opened = true
      },
    )
    const listed = oauth.list()[0]
    expect(listed.ready).toBe(false)
    expect(listed.blockedReason).toMatch(/client id/i)
    const result = await oauth.signIn('huggingface')
    expect(result.status).toBe('error')
    expect(opened).toBe(false)
  })

  it('faz PKCE, guarda token e renova uma vez só em chamadas concorrentes', async () => {
    const dir = await tempDir()
    let tokenCalls = 0
    const idp = await startIdp((body) => {
      tokenCalls += 1
      if (body.grant_type === 'refresh_token') {
        return { access_token: 'novo', refresh_token: 'r2', expires_in: 3600, scope: 'inference-api' }
      }
      return { access_token: 'inicial', refresh_token: 'r1', expires_in: 1, scope: 'inference-api' }
    })
    const oauth = makeConnections(
      dir,
      [
        {
          id: 'huggingface',
          label: 'Hugging Face',
          flavour: 'oidc',
          authorizationUrl: `${idp.base}/authorize`,
          tokenUrl: `${idp.base}/token`,
          apiOrigin: idp.base,
          scopes: ['inference-api'],
          clientId: 'client-abc',
        },
      ],
      browser((url) => {
        expect(url.searchParams.get('client_id')).toBe('client-abc')
        expect(url.searchParams.get('scope')).toBe('inference-api')
        return { code: 'code-1', state: url.searchParams.get('state') ?? undefined }
      }),
    )
    const result = await oauth.signIn('huggingface')
    expect(result.status).toBe('connected')
    const exchange = idp.requests.find((r) => r.path === '/token')
    expect(exchange?.body.grant_type).toBe('authorization_code')
    expect(exchange?.body.client_id).toBe('client-abc')
    expect(exchange?.body.code_verifier).toBeTruthy()

    // expires_in 1 -> already inside the refresh margin, so both calls refresh once.
    tokenCalls = 0
    const url = new URL(`${idp.base}/models`)
    const [a, b] = await Promise.all([oauth.credentials('huggingface', url), oauth.credentials('huggingface', url)])
    expect(a.value).toBe('Bearer novo')
    expect(b.value).toBe('Bearer novo')
    expect(tokenCalls).toBe(1)
  })
})
