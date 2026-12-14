// Official OAuth connections for provider accounts ("Conectar" in Settings).
//
// Modelled on chatgpt.ts: authorization code + PKCE over a 127.0.0.1 loopback
// callback, sealed token storage, origin-bound credentials, single-flight
// refresh. Electron-free so it can be tested in plain Node.
//
// Two wire flavours are supported:
//   - 'openrouter': OpenRouter's PKCE flow, which has no client id. The user
//     authorizes Parallax and receives an API key tied to their own account.
//   - 'oidc': standard authorization code + PKCE with a registered client id
//     (Hugging Face, Google Cloud, GitHub Copilot, Qwen, Claude Platform).
//     These connectors stay disabled until a client id is configured, because
//     registering the app is an external step this code cannot perform.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Sealed } from './chatgpt'
import { sanitizeExternal } from './redact'
import type { OAuthConnectionInfo, OAuthConnectResult } from '../shared/bridge'

const PREFERRED_PORT = 1456
const CALLBACK_PATH = '/oauth/callback'
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000
const REFRESH_MARGIN_MS = 60 * 1000
const UNUSABLE_REFRESH = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
])

export type OAuthFlavour = 'openrouter' | 'oidc' | 'adc'

export interface OAuthConnector {
  /** Parallax provider id this connection belongs to (e.g. "openrouter"). */
  id: string
  label: string
  flavour: OAuthFlavour
  /** Where the user authorizes Parallax. */
  authorizationUrl: string
  /** Where the code is exchanged. */
  tokenUrl: string
  /** Origin the resulting credential may be sent to, and only to. */
  apiOrigin: string
  scopes?: string[]
  /** Registered client id. Required for 'oidc'; empty means the connector is not configured. */
  clientId?: string
  /** For 'oidc': client secret is never allowed here. Left for a backend, if a provider requires one. */
  revokeUrl?: string
  /** Shown to the user when the connector cannot start. */
  blockedReason?: string
  /** flavour "adc": where the Google user credential lives (overridable in tests). */
  adcFile?: string
  /** One line telling the user what to do before connecting. */
  hint?: string
}

export interface OAuthDeps {
  dataDir: string
  seal(plain: string): Sealed
  unseal(sealed: Sealed): string
  openUrl(url: string): Promise<void>
  fetch?: typeof fetch
}

interface SecretApiKey {
  kind: 'api-key'
  apiKey: string
  savedAt: string
}

interface SecretBearer {
  kind: 'bearer'
  accessToken: string
  refreshToken?: string
  idToken?: string
  expiresAt: number
  scopes: string[]
  savedAt: string
}

type Secret = SecretApiKey | SecretBearer

interface ConnectionRecord {
  providerId: string
  clientId?: string
  /** Human label for the account, never a token. */
  account?: string
  /** Origin the credential is bound to. */
  origin: string
  scopes: string[]
  /** OpenRouter: usage and limit of the key Parallax created, when the API reports them. */
  usage?: number
  limit?: number | null
  needsSignIn?: boolean
  secret?: Sealed | null
  lastError?: string
  /** flavour "adc": the credential file this connection refreshes from. */
  adcFile?: string
  /** flavour "adc": project billed for quota (sent as x-goog-user-project). */
  quotaProject?: string
}

interface StoreFile {
  version: 1
  connections: Record<string, ConnectionRecord>
}

interface TokenResponse {
  access_token?: string
  refresh_token?: string
  id_token?: string
  expires_in?: number
  scope?: string
  key?: string
  error?: string
  error_description?: string
}

class OAuthFlowError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'OAuthFlowError'
    this.code = code
  }
}

const b64url = (bytes: Buffer) => bytes.toString('base64url')
const now = () => Date.now()

function callbackPage(message: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Parallax</title></head>
<body style="font-family: system-ui, sans-serif; display: grid; place-items: center; height: 100vh; margin: 0; background: #f7f7f8; color: #0d0d0d">
<p style="font-size: 16px; max-width: 40rem; text-align: center">${message}</p></body></html>`
}

interface Loopback {
  port: number
  redirectUri: string
  result: Promise<URLSearchParams>
  close(): void
}

/** One-shot loopback listener for the single redirect of an attempt. */
function startLoopback(expectedState: string): Promise<Loopback> {
  return new Promise((resolveStart, rejectStart) => {
    let settle!: { resolve(params: URLSearchParams): void; reject(err: Error): void }
    const result = new Promise<URLSearchParams>((resolve, reject) => {
      settle = { resolve, reject }
    })
    result.catch(() => undefined)

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('Não encontrado')
        return
      }
      if (url.searchParams.get('state') !== expectedState) {
        res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' })
        res.end(callbackPage('Este link de autorização não é mais válido. Volte ao Parallax e tente de novo.'))
        // A forged or stale callback must not leave the flow waiting: fail fast.
        settle.reject(new Error('O retorno da autorização não corresponde a esta tentativa. Tente conectar de novo.'))
        return
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(
        callbackPage(
          url.searchParams.has('error')
            ? 'A autorização não foi concluída. Você pode fechar esta aba e voltar ao Parallax.'
            : 'Autorização concluída. Pode fechar esta aba e voltar ao Parallax.',
        ),
      )
      settle.resolve(url.searchParams)
    })

    let closed = false
    const timer = setTimeout(() => close(new Error('A autorização expirou. Tente novamente.')), SIGN_IN_TIMEOUT_MS)
    const close = (reason = new Error('A autorização foi cancelada.')) => {
      if (closed) return
      closed = true
      clearTimeout(timer)
      server.close()
      server.closeAllConnections?.()
      settle.reject(reason)
    }

    const listen = (port: number) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && port !== 0) listen(0)
        else {
          clearTimeout(timer)
          rejectStart(err)
        }
      })
      server.listen(port, '127.0.0.1', () => {
        const actual = (server.address() as AddressInfo).port
        resolveStart({
          port: actual,
          redirectUri: `http://127.0.0.1:${actual}${CALLBACK_PATH}`,
          result,
          close: () => close(),
        })
      })
    }
    listen(PREFERRED_PORT)
  })
}

export class OAuthConnections {
  private data: StoreFile = { version: 1, connections: {} }
  private readonly refreshing = new Map<string, Promise<string>>()
  private pending: { cancel(): void } | null = null
  private writes: Promise<void> = Promise.resolve()
  private readonly deps: OAuthDeps
  private readonly connectors: OAuthConnector[]
  private readonly file: string
  private readonly fetchImpl: typeof fetch

  constructor(deps: OAuthDeps, connectors: OAuthConnector[]) {
    this.deps = deps
    this.connectors = connectors
    this.fetchImpl = deps.fetch ?? fetch
    this.file = join(deps.dataDir, 'oauth.json')
  }

  private connector(providerId: string): OAuthConnector {
    const found = this.connectors.find((c) => c.id === providerId)
    if (!found) throw new Error(`Provedor sem conector OAuth: ${providerId}`)
    return found
  }

  /** Connectors with everything needed to start, and why the others cannot. */
  available(): Array<{ id: string; label: string; ready: boolean; reason?: string }> {
    return this.connectors.map((c) => {
      const reason = this.blockedReason(c)
      return { id: c.id, label: c.label, ready: !reason, reason }
    })
  }

  private blockedReason(connector: OAuthConnector): string | undefined {
    if (connector.blockedReason) return connector.blockedReason
    // ADC needs no registration: the credential is the user's own Google login.
    if (connector.flavour === 'adc') return undefined
    if (connector.flavour === 'oidc' && !connector.clientId) {
      return 'Conector sem client id registrado: registre o aplicativo no provedor e defina o id antes de conectar.'
    }
    return undefined
  }

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as StoreFile
      if (raw?.version === 1) this.data = { ...raw, connections: raw.connections ?? {} }
    } catch {
      // First run, or unreadable file: start empty.
    }
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2)
    this.writes = this.writes
      .catch(() => undefined)
      .then(async () => {
        await mkdir(this.deps.dataDir, { recursive: true })
        const tmp = `${this.file}.${process.pid}.tmp`
        await writeFile(tmp, snapshot, { mode: 0o600 })
        await rename(tmp, this.file)
      })
    return this.writes
  }

  private readSecret(record: ConnectionRecord | undefined): Secret | undefined {
    if (!record?.secret) return undefined
    try {
      return JSON.parse(this.deps.unseal(record.secret)) as Secret
    } catch {
      return undefined
    }
  }

  list(): OAuthConnectionInfo[] {
    const byId = new Map(this.data.connections ? Object.entries(this.data.connections) : [])
    return this.connectors.map((connector) => {
      const record = byId.get(connector.id)
      const secret = this.readSecret(record)
      const ready = !this.blockedReason(connector)
      return {
        providerId: connector.id,
        label: connector.label,
        ready,
        blockedReason: ready ? undefined : this.blockedReason(connector),
        connected: !!secret && !record?.needsSignIn,
        needsSignIn: !!record?.needsSignIn,
        account: record?.account,
        source: secret?.kind === 'api-key' ? 'chave da conta (OAuth)' : secret ? 'token da conta (OAuth)' : undefined,
        hint: connector.hint,
        scopes: record?.scopes ?? [],
        expiresAt: secret && secret.kind === 'bearer' ? secret.expiresAt : undefined,
        usage: record?.usage,
        limit: record?.limit,
        lastError: record?.lastError,
      }
    })
  }

  /**
   * Runs one browser authorization for `providerId`. The loopback callback is
   * matched by state; the PKCE verifier never leaves this process.
   */
  async signIn(providerId: string): Promise<OAuthConnectResult> {
    this.pending?.cancel()
    const connector = this.connector(providerId)
    const blocked = this.blockedReason(connector)
    if (blocked) return { status: 'error', message: blocked }
    if (connector.flavour === 'adc') return this.connectAdc(connector)

    const state = b64url(randomBytes(32))
    const verifier = b64url(randomBytes(48))
    const challenge = b64url(createHash('sha256').update(verifier).digest())

    let loopback: Loopback
    try {
      loopback = await startLoopback(state)
    } catch (err) {
      return { status: 'error', message: messageOf(err) }
    }

    let cancelled = false
    const attempt = {
      cancel: () => {
        cancelled = true
        loopback.close()
      },
    }
    this.pending = attempt

    try {
      const authorizeUrl = this.authorizeUrl(connector, loopback.redirectUri, state, challenge)
      await this.deps.openUrl(authorizeUrl)
      const callback = await loopback.result

      const error = callback.get('error')
      if (error === 'access_denied') return { status: 'declined' }
    if (error) {
      // Provider text is untrusted: it can echo codes or tokens back.
      const detail = sanitizeExternal(callback.get('error_description') ?? '', 200)
      return { status: 'error', message: `A autorização falhou: ${detail || sanitizeExternal(error, 60)}` }
    }

      const code = callback.get('code')
      if (!code) return { status: 'error', message: 'A autorização não retornou um código.' }

      const tokens = await this.exchange(connector, code, verifier, loopback.redirectUri)
      const secret = this.secretFrom(connector, tokens)
      const previousAccount = this.data.connections[providerId]?.account
      const record: ConnectionRecord = {
        providerId,
        clientId: connector.clientId,
        account: this.accountLabel(connector, tokens),
        origin: connector.apiOrigin,
        scopes: this.scopesFrom(connector, tokens),
        needsSignIn: false,
        secret: this.deps.seal(JSON.stringify(secret)),
        lastError: undefined,
      }
      this.data.connections[providerId] = record
      await this.persist()
      // Best effort: OpenRouter reports the credits this key may spend.
      void this.refreshKeyInfo(providerId)
      const switchedFrom = previousAccount && previousAccount !== record.account ? previousAccount : undefined
      return { status: 'connected', info: this.list().find((c) => c.providerId === providerId)!, switchedFrom }
    } catch (err) {
      if (cancelled) return { status: 'cancelled' }
      this.recordError(providerId, messageOf(err))
      return { status: 'error', message: messageOf(err) }
    } finally {
      loopback.close()
      if (this.pending === attempt) this.pending = null
    }
  }

  private authorizeUrl(connector: OAuthConnector, redirectUri: string, state: string, challenge: string): string {
    const url = new URL(connector.authorizationUrl)
    if (connector.flavour === 'openrouter') {
      url.searchParams.set('callback_url', redirectUri)
      url.searchParams.set('code_challenge', challenge)
      url.searchParams.set('code_challenge_method', 'S256')
      url.searchParams.set('state', state)
      url.searchParams.set('key_label', 'Parallax')
      return url.toString()
    }
    url.searchParams.set('client_id', connector.clientId ?? '')
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('state', state)
    url.searchParams.set('code_challenge', challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    if (connector.scopes?.length) url.searchParams.set('scope', connector.scopes.join(' '))
    return url.toString()
  }

  /* ------------------------- Google Cloud (ADC) ------------------------- */

  /** Where the gcloud user credential lives; a configured file wins. */
  private adcPathFor(connector: OAuthConnector): string {
    if (connector.adcFile) return connector.adcFile
    const explicit = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
    if (explicit) return explicit
    const base =
      process.platform === 'win32'
        ? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'gcloud')
        : process.platform === 'darwin'
          ? join(homedir(), 'Library', 'Application Support', 'gcloud')
          : join(homedir(), '.config', 'gcloud')
    return join(base, 'application_default_credentials.json')
  }

  private async readAdc(file: string): Promise<{ clientId: string; clientSecret: string; refreshToken: string; project?: string }> {
    let raw: string
    try {
      raw = await readFile(file, 'utf8')
    } catch {
      throw new OAuthFlowError(
        'adc_missing',
        'Nenhuma credencial do Google Cloud encontrada. Rode "gcloud auth application-default login" e conecte de novo.',
      )
    }
    let json: { type?: string; client_id?: string; client_secret?: string; refresh_token?: string; quota_project_id?: string }
    try {
      json = JSON.parse(raw) as typeof json
    } catch {
      throw new OAuthFlowError('adc_invalid', 'O arquivo de credenciais do Google Cloud não é um JSON válido.')
    }
    if (json.type !== 'authorized_user' || !json.client_id || !json.client_secret || !json.refresh_token) {
      throw new OAuthFlowError(
        'adc_unsupported',
        'Só credencial de usuário (authorized_user) é aceita aqui; service account não é uma conexão de conta.',
      )
    }
    return {
      clientId: json.client_id,
      clientSecret: json.client_secret,
      refreshToken: json.refresh_token,
      project: json.quota_project_id,
    }
  }

  private async adcToken(connector: OAuthConnector, adc: { clientId: string; clientSecret: string; refreshToken: string }): Promise<{ accessToken: string; expiresIn: number }> {
    const res = await this.fetchImpl(connector.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: adc.clientId,
        client_secret: adc.clientSecret,
        refresh_token: adc.refreshToken,
      }).toString(),
    })
    const text = await res.text()
    let json: TokenResponse = {}
    try {
      json = JSON.parse(text) as TokenResponse
    } catch {
      // Non-JSON error body.
    }
    if (!res.ok || typeof json.access_token !== 'string') {
      throw new OAuthFlowError(
        'adc_refresh_failed',
        `O Google recusou a credencial (${json.error ?? res.status}). Rode "gcloud auth application-default login" de novo.`,
      )
    }
    return { accessToken: json.access_token, expiresIn: json.expires_in ?? 3600 }
  }

  private async connectAdc(connector: OAuthConnector): Promise<OAuthConnectResult> {
    const file = this.adcPathFor(connector)
    try {
      const previousAccount = this.data.connections[connector.id]?.account
      const adc = await this.readAdc(file)
      const token = await this.adcToken(connector, adc)
      const secret: SecretBearer = {
        kind: 'bearer',
        accessToken: token.accessToken,
        expiresAt: now() + token.expiresIn * 1000,
        scopes: connector.scopes ?? [],
        savedAt: new Date().toISOString(),
      }
      this.data.connections[connector.id] = {
        providerId: connector.id,
        account: adc.project ?? 'Google Cloud (ADC)',
        origin: connector.apiOrigin,
        scopes: connector.scopes ?? [],
        needsSignIn: false,
        secret: this.deps.seal(JSON.stringify(secret)),
        adcFile: file,
        quotaProject: adc.project,
      }
      await this.persist()
      const switchedFrom = previousAccount && previousAccount !== this.data.connections[connector.id].account ? previousAccount : undefined
      return { status: 'connected', info: this.list().find((c) => c.providerId === connector.id)!, switchedFrom }
    } catch (err) {
      this.recordError(connector.id, messageOf(err))
      return { status: 'error', message: messageOf(err) }
    }
  }

  private async exchange(connector: OAuthConnector, code: string, verifier: string, redirectUri: string): Promise<TokenResponse> {
    if (connector.flavour === 'openrouter') {
      const res = await this.fetchImpl(connector.tokenUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      })
      return this.parseTokens(res, connector)
    }
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: connector.clientId ?? '',
    })
    const res = await this.fetchImpl(connector.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form.toString(),
    })
    return this.parseTokens(res, connector)
  }

  private async parseTokens(res: Response, connector: OAuthConnector): Promise<TokenResponse> {
    const text = await res.text()
    let json: TokenResponse = {}
    try {
      json = JSON.parse(text) as TokenResponse
    } catch {
      // Non-JSON body; fall through.
    }
    if (!res.ok) {
      const code = json.error ?? String(res.status)
    const detail = sanitizeExternal(json.error_description ?? text, 200)
      throw new OAuthFlowError(code, `Falha na autorização de ${connector.label} (${code}): ${String(detail)}`)
    }
    const usable = connector.flavour === 'openrouter' ? typeof json.key === 'string' : typeof json.access_token === 'string'
    if (!usable) throw new OAuthFlowError('invalid_response', `${connector.label} não retornou uma credencial utilizável.`)
    return json
  }

  private secretFrom(connector: OAuthConnector, tokens: TokenResponse): Secret {
    if (connector.flavour === 'openrouter') {
      return { kind: 'api-key', apiKey: String(tokens.key), savedAt: new Date().toISOString() }
    }
    return {
      kind: 'bearer',
      accessToken: String(tokens.access_token),
      refreshToken: tokens.refresh_token,
      idToken: tokens.id_token,
      expiresAt: now() + (tokens.expires_in ?? 3600) * 1000,
      scopes: this.scopesFrom(connector, tokens),
      savedAt: new Date().toISOString(),
    }
  }

  private scopesFrom(connector: OAuthConnector, tokens: TokenResponse): string[] {
    if (tokens.scope) return tokens.scope.split(/[\s+]+/).filter(Boolean)
    return connector.scopes ?? []
  }

  private accountLabel(connector: OAuthConnector, tokens: TokenResponse): string {
    // No userinfo call: the label stays the provider name unless the provider
    // returned an id token with a usable claim. Kept deliberately minimal.
    const claim = decodeJwtPayload(tokens.id_token)
    const email = claim && typeof claim.email === 'string' ? claim.email : undefined
    return email ?? connector.label
  }

  private recordError(providerId: string, message: string): void {
    const record = this.data.connections[providerId]
    if (record) {
      record.lastError = message
      void this.persist()
    }
  }

  /** Reads the account's credit usage from the provider, when documented. */
  private async refreshKeyInfo(providerId: string): Promise<void> {
    const connector = this.connectors.find((c) => c.id === providerId)
    if (!connector || connector.flavour !== 'openrouter') return
    try {
      const credential = await this.credentials(providerId, new URL(`${connector.apiOrigin}/api/v1/key`))
      const res = await this.fetchImpl(`${connector.apiOrigin}/api/v1/key`, {
        headers: { [credential.header]: credential.value, accept: 'application/json' },
      })
      if (!res.ok) return
      const body = (await res.json()) as { data?: { usage?: number; limit?: number | null; label?: string } }
      const record = this.data.connections[providerId]
      if (!record || !body.data) return
      if (typeof body.data.usage === 'number') record.usage = body.data.usage
      if (body.data.limit === null || typeof body.data.limit === 'number') record.limit = body.data.limit
      await this.persist()
    } catch {
      // Informational only; the connection stays valid without it.
    }
  }

  cancel(): void {
    this.pending?.cancel()
  }

  /**
   * The credential for a request to `url`, or a thrown error when the request
   * targets another origin. Never returns a value for a different provider.
   */
  async credentials(
    providerId: string,
    url: URL,
  ): Promise<{ header: string; value: string; extraHeaders?: Record<string, string> }> {
    const connector = this.connector(providerId)
    if (url.origin !== connector.apiOrigin) {
      throw new Error(`A conexão de ${connector.label} só funciona com ${connector.apiOrigin}.`)
    }
    const record = this.data.connections[providerId]
    const secret = this.readSecret(record)
    if (!record || !secret || record.needsSignIn) {
      throw new OAuthFlowError(
        'oauth_sign_in_required',
        `Conecte ${connector.label} em Configurações → Provedores para usar esta conta.`,
      )
    }
    if (secret.kind === 'api-key') {
      return { header: 'authorization', value: `Bearer ${secret.apiKey}` }
    }
    // Google APIs need the quota project alongside a user credential.
    const extraHeaders =
      connector.flavour === 'adc' && record.quotaProject ? { 'x-goog-user-project': record.quotaProject } : undefined
    return {
      header: 'authorization',
      value: `Bearer ${await this.bearer(providerId, connector, record, secret)}`,
      extraHeaders,
    }
  }

  private async bearer(
    providerId: string,
    connector: OAuthConnector,
    record: ConnectionRecord,
    secret: SecretBearer,
  ): Promise<string> {
    if (now() < secret.expiresAt - REFRESH_MARGIN_MS) return secret.accessToken
    // Refresh tokens rotate: one refresh per provider at a time.
    let pending = this.refreshing.get(providerId)
    if (!pending) {
      pending = this.refresh(providerId, connector, record, secret).finally(() => this.refreshing.delete(providerId))
      this.refreshing.set(providerId, pending)
    }
    return pending
  }

  private async refresh(
    providerId: string,
    connector: OAuthConnector,
    record: ConnectionRecord,
    secret: SecretBearer,
  ): Promise<string> {
    const signInAgain = new OAuthFlowError(
      'oauth_sign_in_required',
      `A conexão de ${connector.label} expirou. Reconecte em Configurações → Provedores.`,
    )
    if (record.adcFile) {
      // Google Cloud: the credential file is the source of truth, re-read on every refresh.
      const adc = await this.readAdc(record.adcFile)
      const token = await this.adcToken(connector, adc)
      const renewed: SecretBearer = {
        ...secret,
        accessToken: token.accessToken,
        expiresAt: now() + token.expiresIn * 1000,
        savedAt: new Date().toISOString(),
      }
      this.data.connections[providerId] = { ...record, secret: this.deps.seal(JSON.stringify(renewed)), needsSignIn: false }
      await this.persist()
      return renewed.accessToken
    }
    if (!secret.refreshToken) {
      this.data.connections[providerId] = { ...record, secret: null, needsSignIn: true }
      await this.persist()
      throw signInAgain
    }
    const res = await this.fetchImpl(connector.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: secret.refreshToken,
        client_id: connector.clientId ?? '',
      }).toString(),
    })
    let tokens: TokenResponse
    try {
      tokens = await this.parseTokens(res, connector)
    } catch (err) {
      if (err instanceof OAuthFlowError && UNUSABLE_REFRESH.has(err.code)) {
        this.data.connections[providerId] = { ...record, secret: null, needsSignIn: true }
        await this.persist()
        throw signInAgain
      }
      throw err
    }
    const next: SecretBearer = {
      ...secret,
      accessToken: String(tokens.access_token),
      refreshToken: tokens.refresh_token ?? secret.refreshToken,
      idToken: tokens.id_token ?? secret.idToken,
      expiresAt: now() + (tokens.expires_in ?? 3600) * 1000,
      scopes: this.scopesFrom(connector, tokens),
      savedAt: new Date().toISOString(),
    }
    this.data.connections[providerId] = { ...record, secret: this.deps.seal(JSON.stringify(next)), needsSignIn: false }
    await this.persist()
    return next.accessToken
  }

  /** Revokes when the provider documents a revocation endpoint, then clears tokens. */
  async disconnect(providerId: string): Promise<{ revoked: boolean; revokeUrl?: string }> {
    const connector = this.connector(providerId)
    const record = this.data.connections[providerId]
    if (!record) return { revoked: false }
    const secret = this.readSecret(record)
    // Only a provider-confirmed revocation counts; forgetting locally is not one.
    let revoked = false
    if (connector.revokeUrl && secret) {
      const token = secret.kind === 'bearer' ? secret.refreshToken ?? secret.accessToken : secret.apiKey
      try {
        const res = await this.fetchImpl(connector.revokeUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token, client_id: connector.clientId ?? '' }).toString(),
        })
        revoked = res.ok
      } catch {
        revoked = false
      }
    }
    this.data.connections[providerId] = { ...record, secret: null, needsSignIn: false, lastError: undefined }
    await this.persist()
    let revokeUrl: string | undefined
    if (connector.flavour === 'openrouter' && secret?.kind === 'api-key') {
      // OpenRouter deletes keys with a management key we deliberately do not hold.
      // There is no public per-key URL, so send the user to the keys page
      // instead of inventing a link that does not resolve.
      revokeUrl = 'https://openrouter.ai/settings/keys'
      revoked = false
    }
    if (connector.flavour === 'adc') {
      // Revoking the ADC refresh token would break gcloud itself; only Parallax forgets it.
      revoked = false
    }
    return { revoked, revokeUrl }
  }

  /** Disconnect and forget the record entirely (provider removed). */
  async forget(providerId: string): Promise<void> {
    await this.disconnect(providerId)
    delete this.data.connections[providerId]
    await this.persist()
  }

  /**
   * A request came back 401/403 while using this connection: the credential was
   * revoked or expired upstream. Keep the record (account, scopes) but require
   * a new authorization instead of silently retrying with the same token.
   */
  async markNeedsSignIn(providerId: string, reason = 'O provedor recusou a credencial. Reconecte a conta.'): Promise<void> {
    const record = this.data.connections[providerId]
    if (!record) return
    this.data.connections[providerId] = { ...record, needsSignIn: true, lastError: reason }
    await this.persist()
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function decodeJwtPayload(token: string | undefined): Record<string, unknown> | undefined {
  if (!token) return undefined
  const part = token.split('.')[1]
  if (!part) return undefined
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** Connectors bundled with this build. Client ids come from the environment or are empty (blocked). */
export function defaultConnectors(env: NodeJS.ProcessEnv = process.env): OAuthConnector[] {
  const clientId = (name: string) => {
    const value = env[name]?.trim()
    return value ? value : undefined
  }
  // Test seam: a local stand-in for the provider (never used in a normal install).
  const override = (name: string, fallback: string) => env[name]?.trim() || fallback
  return [
    {
      id: 'openrouter',
      label: 'OpenRouter',
      flavour: 'openrouter',
      authorizationUrl: override('PARALLAX_OAUTH_OPENROUTER_AUTH_URL', 'https://openrouter.ai/auth'),
      tokenUrl: override('PARALLAX_OAUTH_OPENROUTER_TOKEN_URL', 'https://openrouter.ai/api/v1/auth/keys'),
      apiOrigin: override('PARALLAX_OAUTH_OPENROUTER_API_ORIGIN', 'https://openrouter.ai'),
    },
    {
      id: 'huggingface',
      label: 'Hugging Face',
      flavour: 'oidc',
      authorizationUrl: 'https://huggingface.co/oauth/authorize',
      tokenUrl: 'https://huggingface.co/oauth/token',
      apiOrigin: 'https://router.huggingface.co',
      scopes: ['inference-api'],
      clientId: clientId('PARALLAX_OAUTH_HUGGINGFACE_CLIENT_ID'),
      blockedReason: clientId('PARALLAX_OAUTH_HUGGINGFACE_CLIENT_ID')
        ? undefined
        : 'Registre um app OAuth no Hugging Face e defina PARALLAX_OAUTH_HUGGINGFACE_CLIENT_ID. Apps com secret exigem backend e continuam bloqueados no Electron.',
    },
    {
      // Must match the provider preset id so Settings can bind the connector.
      id: 'gemini',
      label: 'Google Cloud (Gemini API)',
      flavour: 'adc',
      authorizationUrl: '',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      apiOrigin: 'https://generativelanguage.googleapis.com',
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      hint: 'Rode "gcloud auth application-default login" e habilite a Gemini API no projeto do Google Cloud.',
    },
    {
      id: 'github-copilot',
      label: 'GitHub Copilot',
      flavour: 'oidc',
      authorizationUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      apiOrigin: 'https://api.githubcopilot.com',
      scopes: ['read:user'],
      clientId: clientId('PARALLAX_OAUTH_GITHUB_COPILOT_CLIENT_ID'),
      blockedReason: clientId('PARALLAX_OAUTH_GITHUB_COPILOT_CLIENT_ID')
        ? undefined
        : 'Exige um GitHub OAuth App registrado. Sem comprovar isolamento do Copilot SDK (sem ferramentas operacionais) o conector fica bloqueado.',
    },
    {
      id: 'qwen',
      label: 'Qwen (Qwen Code)',
      flavour: 'oidc',
      authorizationUrl: 'https://chat.qwen.ai/authorize',
      tokenUrl: 'https://chat.qwen.ai/api/v1/oauth2/token',
      apiOrigin: 'https://dashscope.aliyuncs.com',
      scopes: [],
      clientId: clientId('PARALLAX_OAUTH_QWEN_CLIENT_ID'),
      blockedReason: 'O login OAuth do Qwen Code é para o cliente oficial; não há integração de terceiro documentada. Use QwenCloud/Model Studio ou OpenRouter com chave.',
    },
    {
      id: 'anthropic',
      label: 'Claude Platform (OAuth)',
      flavour: 'oidc',
      authorizationUrl: 'https://console.anthropic.com/oauth/authorize',
      tokenUrl: 'https://console.anthropic.com/v1/oauth/token',
      apiOrigin: 'https://api.anthropic.com',
      scopes: [],
      clientId: clientId('PARALLAX_OAUTH_ANTHROPIC_CLIENT_ID'),
      blockedReason: 'Linked billing / Claude Platform OAuth está em beta e depende de organização elegível, backend autorizado e aprovação do responsável de faturamento.',
    },
  ]
}
