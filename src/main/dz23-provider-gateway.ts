import { createServer, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { HttpRequest } from '../shared/bridge'
import { prepareUpstream, type KeyStore } from './backend'
import type { ChatGPTAuth } from './chatgpt'
import type { OAuthConnections } from './oauth'

const BODY_LIMIT = 1024 * 1024
const RESPONSE_LIMIT = 2 * 1024 * 1024
const TIMEOUT_MS = 60_000
const CLOSE_DRAIN_MS = 1_000
const MAX_IN_FLIGHT = 8
const ALLOWED_HEADERS = new Set(['accept', 'content-type', 'anthropic-version'])
export interface GatewayOptions {
  keys: KeyStore; chatgpt: ChatGPTAuth; oauth?: OAuthConnections
  allowedOrigins: Readonly<Record<string, readonly string[]>>
  allowedBaseURLs?: Readonly<Record<string, string>>
  allowedPaths: Readonly<Record<string, Readonly<Record<'GET' | 'POST', readonly string[]>>>>
  allowedModels: Readonly<Record<string, readonly string[]>>
  /** Credential mode is pinned by the main process; runtime requests cannot switch API key/OAuth/ChatGPT auth. */
  allowedAuth?: Readonly<Record<string, NonNullable<HttpRequest['auth']>>>
  maxCalls: number
  /** Synchronous, side-effect-free policy check. DZ23 must reserve budget before transport. */
  authorize: (request: {providerId: string; model: string; method: 'GET' | 'POST'; url: string; dispatchContext?: ValidatedDispatchContext}) => boolean
  fetcher?: typeof fetch
  timeoutMs?: number
}
export interface ProviderGatewayRuntimeRoute {
  providerId: string; origin: string; baseURL: string; paths: {GET: string[]; POST: string[]}; models: string[]
  auth: {providerId: string; header: string; prefix?: string; source: 'key' | 'oauth' | 'chatgpt'}
}
export interface LocalProviderGateway { url: string; token: string; routes: ProviderGatewayRuntimeRoute[]; close(): Promise<void> }
export interface ProviderDispatchContext {
  schema_version: 1; scope: 'mission' | 'system'; provider: string; model: string
  reservation_id: string; attempt_id: string; provider_call_id: string
  project_id?: string; mission_id?: string; operation?: 'health_check' | 'verify_model'
}
type ValidatedDispatchContext = Readonly<ProviderDispatchContext>

function safeError(): { error: string } { return { error: 'Provider request failed' } }
function validProviderId(value: string): boolean { return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value) }
function validateRoutes(options: GatewayOptions): {
  origins: Map<string, ReadonlySet<string>>
  paths: Map<string, Readonly<Record<'GET' | 'POST', ReadonlySet<string>>>>
  models: Map<string, ReadonlySet<string>>
  auth: Map<string, NonNullable<HttpRequest['auth']>>
  runtimeRoutes: ProviderGatewayRuntimeRoute[]
} {
  if (!options || !options.keys || !options.chatgpt || !options.allowedOrigins || !options.allowedPaths || !options.allowedModels
      || typeof options.authorize !== 'function' || !Number.isSafeInteger(options.maxCalls) || options.maxCalls < 1 || options.maxCalls > 1000
      || typeof options.allowedOrigins !== 'object' || typeof options.allowedPaths !== 'object' || typeof options.allowedModels !== 'object') throw new TypeError('Gateway routes are required')
  const ids = new Set([...Object.keys(options.allowedOrigins), ...Object.keys(options.allowedPaths), ...Object.keys(options.allowedModels)])
  if (!ids.size) throw new TypeError('At least one provider route is required')
  const originsByProvider = new Map<string, ReadonlySet<string>>()
  const pathsByProvider = new Map<string, Readonly<Record<'GET' | 'POST', ReadonlySet<string>>>>()
  const modelsByProvider = new Map<string, ReadonlySet<string>>()
  const authByProvider = new Map<string, NonNullable<HttpRequest['auth']>>()
  const runtimeRoutes: ProviderGatewayRuntimeRoute[] = []
  for (const id of ids) {
    const origins = Object.hasOwn(options.allowedOrigins, id) ? options.allowedOrigins[id] : undefined
    const paths = Object.hasOwn(options.allowedPaths, id) ? options.allowedPaths[id] : undefined
    const models = Object.hasOwn(options.allowedModels, id) ? options.allowedModels[id] : undefined
    const pathLists = paths && [paths.GET, paths.POST]
    if (!validProviderId(id) || !Array.isArray(origins) || origins.length === 0 || !Array.isArray(models) || models.length === 0
      || models.some(model => typeof model !== 'string' || !model.trim() || model.length > 256 || /[\r\n]/.test(model))
      || !paths || typeof paths !== 'object' || Array.isArray(paths)
      || origins.some(origin => {
        if (typeof origin !== 'string') return true
          try { const parsed = new URL(origin); return parsed.origin !== origin || parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' }
        catch { return true }
      })
      || !pathLists || pathLists.some(list => !Array.isArray(list))
      || pathLists.some(list => list.some(path => typeof path !== 'string' || !path.startsWith('/') || path.includes('?') || path.includes('#') || path.includes('\\') || path.split('/').includes('..')))) {
      throw new TypeError('Provider route configuration is invalid')
    }
    originsByProvider.set(id, new Set(origins))
    pathsByProvider.set(id, {GET: new Set(paths.GET), POST: new Set(paths.POST)})
    modelsByProvider.set(id, new Set(models))
    const auth = options.allowedAuth?.[id] ?? {providerId: id, header: 'authorization', prefix: '', source: 'key' as const}
    if (!auth || auth.providerId !== id || !['key', 'oauth', 'chatgpt'].includes(auth.source ?? '')
        || !['authorization', 'x-api-key', 'anthropic-api-key'].includes(auth.header.toLowerCase())
        || (auth.source === 'key' && (typeof (auth.prefix ?? '') !== 'string' || (auth.prefix ?? '').length > 32 || /[\r\n]/.test(auth.prefix ?? '')))
        || (auth.source !== 'key' && auth.header.toLowerCase() !== 'authorization')) throw new TypeError('Provider route credential configuration is invalid')
    const pinnedAuth = Object.freeze({providerId: id, header: auth.header.toLowerCase(), source: auth.source as 'key' | 'oauth' | 'chatgpt',
      ...(auth.prefix === undefined ? {} : {prefix: auth.prefix})})
    authByProvider.set(id, pinnedAuth)
    if (origins.length !== 1) throw new TypeError('Provider route must use exactly one HTTPS origin per runtime')
    const baseURL = options.allowedBaseURLs?.[id] ?? origins[0]
    let base: URL
    try { base = new URL(baseURL) } catch { throw new TypeError('Provider route base URL is invalid') }
    const normalizedBaseURL = base.href.replace(/\/+$/, '')
    if (base.protocol !== 'https:' || normalizedBaseURL !== baseURL.replace(/\/+$/, '') || base.origin !== origins[0]
        || base.username || base.password || base.search || base.hash) throw new TypeError('Provider route base URL is invalid')
    for (const origin of origins) runtimeRoutes.push({providerId: id, origin, baseURL: base.href.replace(/\/$/, ''),
      paths: {GET: [...paths.GET], POST: [...paths.POST]}, models: [...models], auth: pinnedAuth})
  }
  return {origins: originsByProvider, paths: pathsByProvider, models: modelsByProvider, auth: authByProvider, runtimeRoutes}
}
function equalToken(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
function validDispatchContext(value: unknown, providerId: string, model: string): value is ProviderDispatchContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const context = value as Record<string, unknown>
  const validId = (entry: unknown) => typeof entry === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(entry)
  if (context.schema_version !== 1 || !['mission', 'system'].includes(String(context.scope))
      || context.provider !== providerId || context.model !== model
      || !validId(context.reservation_id) || !validId(context.attempt_id) || !validId(context.provider_call_id)) return false
  const validScope = context.scope === 'mission'
    ? validId(context.project_id) && validId(context.mission_id) && context.operation === undefined
    : context.project_id === undefined && context.mission_id === undefined
      && ['health_check', 'verify_model'].includes(String(context.operation))
  return Boolean(validScope) && Object.keys(context).every(key => ['schema_version','scope','provider','model','reservation_id','attempt_id','provider_call_id','project_id','mission_id','operation'].includes(key))
}
function json(res: import('node:http').ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'connection': 'close' })
  res.end(JSON.stringify(value))
}
function raceAbort<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('Operation cancelled'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('Operation cancelled'))
    signal.addEventListener('abort', onAbort, {once: true})
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}
function waitForActiveDrain(active: Set<AbortController>, waiters: Array<() => void>): Promise<void> {
  if (active.size === 0) return Promise.resolve()
  return new Promise(resolve => {
    let timer: NodeJS.Timeout
    const finish = () => {
      clearTimeout(timer)
      const index = waiters.indexOf(finish)
      if (index >= 0) waiters.splice(index, 1)
      resolve()
    }
    timer = setTimeout(finish, CLOSE_DRAIN_MS)
    waiters.push(finish)
  })
}

export async function startLocalProviderGateway(options: GatewayOptions): Promise<LocalProviderGateway> {
  const routes = validateRoutes(options)
  const maxCalls = options.maxCalls
  const authorize = options.authorize
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > TIMEOUT_MS) throw new RangeError('Gateway timeout is outside the supported range')
  const token = randomBytes(32).toString('hex')
  let closePromise: Promise<void> | undefined
  let authorizedCalls = 0
  // A provider call receipt is single-use for the lifetime of this gateway.
  // Keep it consumed even if credential resolution or transport fails, since
  // retrying an uncertain external effect could duplicate a billed request.
  const consumedCallIds = new Set<string>()
  const consumedReservationIds = new Set<string>()
  const consumedAttemptIds = new Set<string>()
  const active = new Set<AbortController>()
  const activeWaiters: Array<() => void> = []
  const drainingTransports = new Set<AbortController>()
  const transportWaiters: Array<() => void> = []
  const fetcher = options.fetcher ?? fetch
  const server: Server = createServer({maxHeaderSize: 16 * 1024}, async (req, res) => {
    const authorization = req.headers.authorization
    if (req.method !== 'POST' || req.url !== '/v1/request' || typeof authorization !== 'string' || !authorization.startsWith('Bearer ')
      || !equalToken(authorization.slice(7), token)) return json(res, 401, safeError())
    if (active.size >= MAX_IN_FLIGHT) return json(res, 429, safeError())
    const abort = new AbortController()
    active.add(abort)
    let timedOut = false
    let timer: NodeJS.Timeout | undefined
    let requestBodyComplete = false
    let upstreamStarted = false
    timer = setTimeout(() => {
      timedOut = true
      abort.abort()
      if (!requestBodyComplete || !upstreamStarted) req.destroy()
    }, timeoutMs)
    const onRequestAborted = () => abort.abort()
    const onResponseClosed = () => { if (!res.writableEnded) abort.abort() }
    req.on('aborted', onRequestAborted)
    res.on('close', onResponseClosed)
    try {
      const chunks: Buffer[] = []; let size = 0
      for await (const part of req) { size += part.length; if (size > BODY_LIMIT) { abort.abort(); return json(res, 413, safeError()) }; chunks.push(Buffer.from(part)) }
      requestBodyComplete = true
      let raw: string
      try { raw = new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)) } catch { return json(res, 400, safeError()) }
      let input: { providerId?: unknown; url?: unknown; method?: unknown; headers?: unknown; body?: unknown; auth?: unknown; dispatchContext?: unknown }
      try { input = JSON.parse(raw) as typeof input } catch { return json(res, 400, safeError()) }
      if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.providerId !== 'string' || !validProviderId(input.providerId) || typeof input.url !== 'string' || input.url.length > 2048
        || !['GET','POST'].includes(String(input.method)) || (input.body !== undefined && typeof input.body !== 'string')
        || (input.headers !== undefined && (!input.headers || typeof input.headers !== 'object' || Array.isArray(input.headers)))
        || !input.auth || typeof input.auth !== 'object' || Array.isArray(input.auth)
        || Object.keys(input).some(key => !['providerId','url','method','headers','body','auth','dispatchContext'].includes(key))) return json(res, 400, safeError())
      let url: URL
      try { url = new URL(input.url) } catch { return json(res, 400, safeError()) }
      const origins = routes.origins.get(input.providerId)
      const paths = routes.paths.get(input.providerId)
      const allowedPath = paths?.[input.method as 'GET' | 'POST'].has(url.pathname) === true
      const auth = input.auth as NonNullable<HttpRequest['auth']>
      const headers = (input.headers ?? {}) as Record<string, unknown>
      const validHeaders = Object.entries(headers).every(([name, value]) => ALLOWED_HEADERS.has(name.toLowerCase())
        && typeof value === 'string' && value.length <= 256 && !/[\r\n]/.test(value))
      const allowedAuthHeaders = new Set(['authorization', 'x-api-key', 'anthropic-api-key'])
      const validAuth = auth?.providerId === input.providerId && typeof auth.header === 'string'
        && ['key', 'oauth', 'chatgpt'].includes(auth?.source ?? '')
        && (auth.source !== 'key' || (typeof auth.header === 'string' && allowedAuthHeaders.has(auth.header.toLowerCase())
          && typeof (auth.prefix ?? '') === 'string' && (auth.prefix ?? '').length <= 32 && !/[\r\n]/.test(auth.prefix ?? '')))
        && (auth.source === 'key' || auth.header.toLowerCase() === 'authorization')
      const pinnedAuth = routes.auth.get(input.providerId)
      const authMatches = !!pinnedAuth && auth.providerId === pinnedAuth.providerId && typeof auth.header === 'string'
        && auth.header.toLowerCase() === pinnedAuth.header.toLowerCase()
        && (auth.source ?? '') === (pinnedAuth.source ?? '') && (auth.prefix ?? '') === (pinnedAuth.prefix ?? '')
      if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search
        || !origins?.has(url.origin) || !allowedPath || !validHeaders
        || !validAuth || !authMatches) return json(res, 400, safeError())
      const contentType = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1]
      if (input.method === 'POST' && (typeof input.body !== 'string' || Buffer.byteLength(input.body) > BODY_LIMIT || !/^application\/json(?:\s*;|$)/i.test(String(contentType ?? '')))) return json(res, 400, safeError())
      if (input.method === 'GET' && input.body !== undefined) return json(res, 400, safeError())
      let model = ''
      let dispatchContext: ValidatedDispatchContext | undefined
      if (input.method === 'POST') {
        let body: unknown
        try { body = JSON.parse(input.body as string) } catch { return json(res, 400, safeError()) }
        const models = routes.models.get(input.providerId)
        if (!body || typeof body !== 'object' || Array.isArray(body) || typeof (body as Record<string, unknown>).model !== 'string'
          || !models?.has((body as Record<string, string>).model)) return json(res, 403, safeError())
        model = (body as Record<string, string>).model
        if (!validDispatchContext(input.dispatchContext, input.providerId, model)) return json(res, 403, safeError())
        dispatchContext = Object.freeze({...input.dispatchContext})
      }
      if (authorizedCalls >= maxCalls) return json(res, 403, safeError())
      authorizedCalls += 1
      let permitted: boolean
      try {
        const decision: unknown = authorize({providerId: input.providerId, model, method: input.method as 'GET' | 'POST', url: url.href, ...(dispatchContext ? {dispatchContext} : {})})
        if (typeof decision !== 'boolean') throw new TypeError('Gateway authorization must be synchronous')
        permitted = decision
      }
      catch (error) { authorizedCalls -= 1; throw error }
      if (!permitted) { authorizedCalls -= 1; return json(res, 403, safeError()) }
      if (dispatchContext) {
        if (consumedCallIds.has(dispatchContext.provider_call_id) || consumedReservationIds.has(dispatchContext.reservation_id)
            || consumedAttemptIds.has(dispatchContext.attempt_id)) {
          authorizedCalls -= 1
          return json(res, 409, safeError())
        }
        consumedCallIds.add(dispatchContext.provider_call_id)
        consumedReservationIds.add(dispatchContext.reservation_id)
        consumedAttemptIds.add(dispatchContext.attempt_id)
      }
      const request = { id: 'gateway', url: url.href, method: input.method as string, headers: headers as Record<string,string>, body: input.body as string | undefined, auth: pinnedAuth }
      const upstream = await raceAbort(prepareUpstream(request, options.keys, options.chatgpt, options.oauth), abort.signal)
      if (abort.signal.aborted) throw new Error('request timed out or cancelled')
      upstreamStarted = true
      const transport = fetcher(upstream.url, { ...upstream.init, signal: abort.signal, redirect: 'error' })
      // A transport that resolves after cancellation must release its response body.
      let response: Response
      try { response = await raceAbort(transport, abort.signal) }
      catch (error) {
        // Keep cleanup visible to close(), without delaying the request deadline.
        drainingTransports.add(abort)
        const cleanup = transport.then(late => late.body?.cancel().catch(() => undefined), () => undefined)
        void cleanup.finally(() => {
          drainingTransports.delete(abort)
          if (drainingTransports.size === 0) for (const resolve of transportWaiters.splice(0)) resolve()
        })
        throw error
      }
      if (abort.signal.aborted) { await response.body?.cancel().catch(() => undefined); throw new Error('request timed out or cancelled') }
      const declaredHeader = response.headers.get('content-length')
      if (declaredHeader !== null && (!/^\d+$/.test(declaredHeader) || Number(declaredHeader) > RESPONSE_LIMIT)) {
        await response.body?.cancel().catch(() => undefined)
        return json(res, 502, safeError())
      }
      const responseChunks: Buffer[] = []; let responseSize = 0
      const responseType = response.headers.get('content-type') ?? ''
      if (!/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(responseType)) {
        await response.body?.cancel().catch(() => undefined)
        return json(res, 502, safeError())
      }
      if (response.body) {
        const reader = response.body.getReader()
        let cancelPromise: Promise<void> | undefined
        const cancelReader = () => { cancelPromise ??= reader.cancel().then(() => undefined, () => undefined) }
        if (abort.signal.aborted) cancelReader()
        else abort.signal.addEventListener('abort', cancelReader, {once: true})
        try {
          while (true) {
            const {done, value} = await reader.read()
            if (done) break
            responseSize += value.byteLength
            if (responseSize > RESPONSE_LIMIT) { await reader.cancel(); return json(res, 502, safeError()) }
            responseChunks.push(Buffer.from(value))
          }
        } catch (error) {
          if (abort.signal.aborted) await reader.cancel().catch(() => undefined)
          throw error
        } finally {
          abort.signal.removeEventListener('abort', cancelReader)
          if (abort.signal.aborted && cancelPromise) await cancelPromise
          reader.releaseLock()
        }
      }
      res.writeHead(response.status, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' })
      res.end(Buffer.concat(responseChunks))
    } catch { if (!res.headersSent && !res.destroyed) json(res, timedOut ? 504 : 502, safeError()); else res.destroy() }
    finally {
      if (timer) clearTimeout(timer)
      req.off('aborted', onRequestAborted)
      res.off('close', onResponseClosed)
      active.delete(abort)
      if (active.size === 0) for (const resolve of activeWaiters.splice(0)) resolve()
    }
  })
  server.headersTimeout = 10_000
  server.requestTimeout = 35_000
  server.keepAliveTimeout = 1_000
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Local gateway bind failed')
  const close = (): Promise<void> => {
    if (closePromise) return closePromise
    closePromise = (async () => {
      for (const controller of active) controller.abort()
      const stopped = new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()))
      server.closeAllConnections()
      await stopped
      await waitForActiveDrain(active, activeWaiters)
      await waitForActiveDrain(drainingTransports, transportWaiters)
    })()
    return closePromise
  }
  return { url: `http://127.0.0.1:${address.port}/v1/request`, token, routes: routes.runtimeRoutes, close }
}

const DZ23_PROVIDER_PROTOCOLS = Object.freeze({
  openai: 'openai', anthropic: 'anthropic', gemini: 'openai', gemini_vertex: 'openai', openrouter: 'openai', groq: 'openai',
  deepseek: 'openai', mistral: 'openai', xai: 'openai', together: 'openai',
} as const)

function resolveProviderRoute(options: {
  keys: KeyStore; providerId: string; model: string; baseURL: string; authSource?: 'key' | 'oauth'; oauth?: OAuthConnections
}): {origin: string; baseURL: string; path: string; auth: NonNullable<HttpRequest['auth']>} {
  const protocol = DZ23_PROVIDER_PROTOCOLS[options.providerId as keyof typeof DZ23_PROVIDER_PROTOCOLS]
  if (!protocol || typeof options.model !== 'string' || !options.model.trim() || options.model.length > 256 || /[\r\n]/.test(options.model)) {
    throw new TypeError('DZ23 provider or model is not supported by the local gateway')
  }
  let base: URL
  try { base = new URL(options.baseURL) } catch { throw new TypeError('Provider base URL is invalid') }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash
      || base.href.replace(/\/+$/, '') !== options.baseURL.replace(/\/+$/, '')) throw new TypeError('Provider base URL must be canonical HTTPS without credentials')
  const endpointSuffix = protocol === 'anthropic' ? '/messages' : '/chat/completions'
  if (base.pathname.replace(/\/+$/, '').endsWith(endpointSuffix)) throw new TypeError('Provider base URL must not include the chat completion endpoint')
  const authSource = options.authSource ?? 'key'
  if (authSource !== 'key' && authSource !== 'oauth') throw new TypeError('Mission provider authentication source is unsupported')
  let auth: NonNullable<HttpRequest['auth']>
  if (authSource === 'oauth') {
    const connection = options.oauth?.list().find(entry => entry.providerId === options.providerId)
    if (!connection?.ready || !connection.connected || connection.needsSignIn) {
      throw new Error('A ready, connected OAuth account for this provider is required')
    }
    auth = {providerId: options.providerId, header: 'authorization', source: 'oauth'}
  } else {
    const saved = options.keys.list().find(entry => entry.providerId === options.providerId)
    if (!saved?.encrypted || saved.origin !== base.origin) throw new Error('A saved API key for this provider and exact origin is required')
    auth = protocol === 'anthropic'
      ? {providerId: options.providerId, header: 'x-api-key', source: 'key'}
      : {providerId: options.providerId, header: 'authorization', prefix: 'Bearer ', source: 'key'}
  }
  const normalizedBaseURL = base.href.replace(/\/+$/, '')
  const endpoint = new URL(`${normalizedBaseURL}/${protocol === 'anthropic' ? 'messages' : 'chat/completions'}`)
  return {origin: base.origin, baseURL: normalizedBaseURL, path: endpoint.pathname, auth}
}

/** Start a one-call gateway session pinned to one user-selected model and credential source. */
export async function startProviderGatewayForModel(options: {
  keys: KeyStore; chatgpt: ChatGPTAuth; oauth?: OAuthConnections; providerId: string; model: string; baseURL: string
  authSource?: 'key' | 'oauth'
  timeoutMs?:number
  fetcher?: typeof fetch
}): Promise<LocalProviderGateway> {
  const route = resolveProviderRoute({...options, authSource: options.authSource ?? 'key'})
  return startLocalProviderGateway({
    keys: options.keys, chatgpt: options.chatgpt, oauth: options.oauth,
    allowedOrigins: {[options.providerId]: [route.origin]}, allowedBaseURLs: {[options.providerId]: route.baseURL},
    allowedPaths: {[options.providerId]: {GET: [], POST: [route.path]}},
    allowedModels: {[options.providerId]: [options.model]}, allowedAuth: {[options.providerId]: route.auth}, maxCalls: 1,
    timeoutMs:options.timeoutMs,
    authorize: request => request.method === 'POST' && request.providerId === options.providerId && request.model === options.model
      && request.dispatchContext?.scope === 'system' && request.dispatchContext.operation === 'verify_model'
      && request.dispatchContext.provider === options.providerId && request.dispatchContext.model === options.model,
    ...(options.fetcher ? {fetcher: options.fetcher} : {}),
  })
}

/** Start a bounded gateway pinned to one provider/model and one main-process-selected credential source for mission dispatches only. */
export async function startProviderGatewayForMission(options: {
  keys: KeyStore; chatgpt: ChatGPTAuth; oauth?: OAuthConnections; providerId: string; model: string; baseURL: string
  authSource: 'key' | 'oauth'
  projectId: string; missionId: string
  maxCalls: number; fetcher?: typeof fetch
}): Promise<LocalProviderGateway> {
  if (options.authSource !== 'key' && options.authSource !== 'oauth') {
    throw new TypeError('Mission provider authentication source must be selected explicitly by trusted composition')
  }
  if (!Number.isSafeInteger(options.maxCalls) || options.maxCalls < 1 || options.maxCalls > 100) {
    throw new RangeError('Mission gateway maxCalls must be an integer from 1 to 100')
  }
  const missionIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
  if (typeof options.projectId !== 'string' || !/^parallax-[a-f0-9]{32}$/.test(options.projectId)
      || typeof options.missionId !== 'string' || !missionIdPattern.test(options.missionId)) {
    throw new TypeError('Mission gateway requires one registered Parallax project and a valid mission id')
  }
  const route = resolveProviderRoute(options)
  return startLocalProviderGateway({keys: options.keys, chatgpt: options.chatgpt, oauth: options.oauth,
    allowedOrigins: {[options.providerId]: [route.origin]}, allowedBaseURLs: {[options.providerId]: route.baseURL},
    allowedPaths: {[options.providerId]: {GET: [], POST: [route.path]}}, allowedModels: {[options.providerId]: [options.model]},
    allowedAuth: {[options.providerId]: route.auth}, maxCalls: options.maxCalls,
    authorize: request => request.method === 'POST' && request.providerId === options.providerId && request.model === options.model
      && request.dispatchContext?.scope === 'mission' && request.dispatchContext.provider === options.providerId
      && request.dispatchContext.model === options.model && request.dispatchContext.project_id === options.projectId
      && request.dispatchContext.mission_id === options.missionId,
    ...(options.fetcher ? {fetcher: options.fetcher} : {}),
  })
}

export interface MissionProviderTarget {
  providerId: string
  model: string
  baseURL: string
  authSource: 'key' | 'oauth'
}

/**
 * Start a mission-scoped gateway for an explicit, bounded set of model targets.
 * The main process supplies the target list after owner consent; the renderer
 * never gets credentials and a request cannot switch mission, provider, model,
 * origin, path, or authentication source.
 */
export async function startProviderGatewayForMissionTargets(options: {
  keys: KeyStore; chatgpt: ChatGPTAuth; oauth?: OAuthConnections; targets: readonly MissionProviderTarget[]
  projectId: string; missionId: string; maxCalls: number; fetcher?: typeof fetch
}): Promise<LocalProviderGateway> {
  const missionIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
  if (typeof options.projectId !== 'string' || !/^parallax-[a-f0-9]{32}$/.test(options.projectId)
      || typeof options.missionId !== 'string' || !missionIdPattern.test(options.missionId)) {
    throw new TypeError('Mission gateway requires one registered Parallax project and a valid mission id')
  }
  if (!Number.isSafeInteger(options.maxCalls) || options.maxCalls < 1 || options.maxCalls > 100) {
    throw new RangeError('Mission gateway maxCalls must be an integer from 1 to 100')
  }
  if (!Array.isArray(options.targets) || options.targets.length < 2 || options.targets.length > 7) {
    throw new RangeError('A mission gateway requires 2-7 explicit provider/model targets')
  }

  const seen = new Set<string>()
  const routeByProvider = new Map<string, {origin: string; baseURL: string; path: string; auth: NonNullable<HttpRequest['auth']>; models: string[]}>()
  for (const target of options.targets) {
    if (!target || typeof target !== 'object' || Array.isArray(target)
        || Object.keys(target).some(key => !['providerId', 'model', 'baseURL', 'authSource'].includes(key))) {
      throw new TypeError('Mission gateway target contains unsupported fields')
    }
    const route = resolveProviderRoute({...options, ...target})
    const key = `${target.providerId}:${target.model}`
    if (seen.has(key)) throw new TypeError('Mission gateway targets must be unique provider/model pairs')
    seen.add(key)
    const existing = routeByProvider.get(target.providerId)
    if (existing) {
      if (existing.origin !== route.origin || existing.baseURL !== route.baseURL
          || existing.path !== route.path || JSON.stringify(existing.auth) !== JSON.stringify(route.auth)) {
        throw new TypeError('Mission gateway targets for one provider must share its configured origin, protocol and credential source')
      }
      existing.models.push(target.model)
    } else {
      routeByProvider.set(target.providerId, {...route, models: [target.model]})
    }
  }

  const allowedOrigins: Record<string, string[]> = Object.create(null)
  const allowedBaseURLs: Record<string, string> = Object.create(null)
  const allowedPaths: Record<string, {GET: string[]; POST: string[]}> = Object.create(null)
  const allowedModels: Record<string, string[]> = Object.create(null)
  const allowedAuth: Record<string, NonNullable<HttpRequest['auth']>> = Object.create(null)
  for (const [providerId, route] of routeByProvider) {
    allowedOrigins[providerId] = [route.origin]
    allowedBaseURLs[providerId] = route.baseURL
    allowedPaths[providerId] = {GET: [], POST: [route.path]}
    allowedModels[providerId] = [...new Set(route.models)]
    allowedAuth[providerId] = route.auth
  }
  const targetPairs = new Set(options.targets.map(target => `${target.providerId}:${target.model}`))
  return startLocalProviderGateway({
    keys: options.keys, chatgpt: options.chatgpt, oauth: options.oauth,
    allowedOrigins, allowedBaseURLs, allowedPaths, allowedModels, allowedAuth, maxCalls: options.maxCalls,
    authorize: request => request.method === 'POST' && targetPairs.has(`${request.providerId}:${request.model}`)
      && request.dispatchContext?.scope === 'mission' && request.dispatchContext.project_id === options.projectId
      && request.dispatchContext.mission_id === options.missionId
      && request.dispatchContext.provider === request.providerId && request.dispatchContext.model === request.model,
    ...(options.fetcher ? {fetcher: options.fetcher} : {}),
  })
}
