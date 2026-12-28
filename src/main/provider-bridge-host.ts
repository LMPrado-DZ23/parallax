import { randomBytes } from 'node:crypto'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'

const MAX_LINE_BYTES = 1_048_576
const MAX_PENDING = 32
const REQUEST_TIMEOUT_MS = 30_000

export type ProviderBridgeMethod =
  | 'review_analyze' | 'review_synthesize'
  | 'refresh_provider_catalog'
  | 'routing_status' | 'routing_set'
  | 'results_status' | 'results_set_enabled' | 'results_read' | 'results_export' | 'results_delete' | 'results_save'
  | 'proxy_auth_status'
  | 'proxy_auth_create'
  | 'proxy_auth_revoke'
  | 'ping'
  | 'state'
  | 'catalog'
  | 'get_settings'
  | 'set_setting'
  | 'dsh_providers'
  | 'import_dsh_providers'
  | 'presets'
  | 'provider_detail'
  | 'update_provider'
  | 'add_provider'
  | 'add_oauth_provider'
  | 'remove_provider'
  | 'set_active_model'
  | 'oauth_status'
  | 'oauth_set_credential_mode'
  | 'oauth_set_cli_refresh_writeback'
  | 'oauth_refresh'
  | 'get_logs'
  | 'get_metrics'
  | 'fetch_models'
  | 'test_provider'
  | 'oauth_begin'
  | 'oauth_cancel'
  | 'start_proxy'
  | 'stop_proxy'
  | 'desktop_targets'
  | 'desktop_target_connect'
  | 'desktop_target_disconnect'
  | 'desktop_target_activate'

export type DesktopTargetId = 'claude_code' | 'claude_desktop' | 'codex'

type Response = { id: number; ok: true; result: unknown } | { id: number; ok: false; error?: { message?: string } }
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
type Child = ChildProcessWithoutNullStreams
type ChatRequest = { providerName: string; modelId: string; protocol: string; messages: unknown[]; options: Record<string, unknown> }
type Options = {
  userData: string
  integrationDir: string
  pythonExecutable: string
  pythonArgs?: string[]
  spawnProcess?: typeof spawn
  requestTimeoutMs?: number
}

function safePythonEnv(userData: string, localToken: string): NodeJS.ProcessEnv {
  const allow = process.platform === 'win32'
    ? ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']
    : ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL']
  const env: NodeJS.ProcessEnv = {}
  for (const key of allow) {
    const value = process.env[key]
    if (value) env[key] = value
  }
  const oauthRoot = path.join(userData, 'provider-bridge', 'oauth')
  env.PYTHONIOENCODING = 'utf-8'
  env.AI_BRIDGE_HOME = path.join(userData, 'provider-bridge')
  env.AI_BRIDGE_KEYRING_SERVICE = 'parallax-provider-bridge'
  env.AI_BRIDGE_LOCAL_TOKEN = localToken
  // OAuth tokens belong to Parallax's Bridge store. Never discover or refresh
  // credentials from the user's independent CLI profiles implicitly.
  env.CODEX_HOME = path.join(oauthRoot, 'codex')
  env.AI_BRIDGE_CLAUDE_CREDENTIALS = path.join(oauthRoot, 'claude', 'credentials.json')
  env.AI_BRIDGE_GEMINI_CREDENTIALS = path.join(oauthRoot, 'gemini', 'oauth_creds.json')
  env.AI_BRIDGE_GCLOUD_ADC = path.join(oauthRoot, 'gcloud', 'application_default_credentials.json')
  env.AI_BRIDGE_HF_TOKEN_FILE = path.join(oauthRoot, 'huggingface', 'token')
  env.AI_BRIDGE_WRANGLER_CONFIG = path.join(oauthRoot, 'wrangler', 'config.toml')
  env.AI_BRIDGE_GH_HOSTS = path.join(oauthRoot, 'github', 'hosts.yml')
  return env
}

export function createProviderBridgeHost(options: Options) {
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
  if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > 120_000) {
    throw new Error('Invalid AI Bridge request timeout.')
  }
  let child: Child | undefined
  let receiveBuffer = Buffer.alloc(0)
  let nextId = 0
  let closed = false
  let failed: Error | undefined
  const pending = new Map<number, Pending>()
  const spawnProcess = options.spawnProcess ?? spawn
  const localToken = randomBytes(32).toString('base64url')

  function fail(error: Error) {
    if (failed) return
    failed = error
    for (const item of pending.values()) {
      clearTimeout(item.timer)
      item.reject(error)
    }
    pending.clear()
    const previous = child
    child = undefined
    receiveBuffer = Buffer.alloc(0)
    previous?.kill()
  }

  function acceptLine(line: Buffer) {
    let message: Response
    try {
      message = JSON.parse(line.toString('utf8')) as Response
    } catch {
      fail(new Error('AI Bridge returned invalid JSON on its private control channel.'))
      child?.kill()
      return
    }
    if (!message || !Number.isSafeInteger(message.id) || typeof message.ok !== 'boolean') {
      fail(new Error('AI Bridge returned an invalid control response.'))
      child?.kill()
      return
    }
    const item = pending.get(message.id)
    if (!item) return
    pending.delete(message.id)
    clearTimeout(item.timer)
    if (message.ok) item.resolve(message.result)
    else item.reject(new Error(typeof message.error?.message === 'string' ? message.error.message.slice(0, 500) : 'AI Bridge operation failed.'))
  }

  function onStdout(chunk: Buffer) {
    receiveBuffer = Buffer.concat([receiveBuffer, chunk])
    if (receiveBuffer.length > MAX_LINE_BYTES && !receiveBuffer.includes(0x0a)) {
      fail(new Error('AI Bridge response exceeded the size limit.'))
      child?.kill()
      return
    }
    for (;;) {
      const newline = receiveBuffer.indexOf(0x0a)
      if (newline < 0) break
      if (newline > MAX_LINE_BYTES) {
        fail(new Error('AI Bridge response exceeded the size limit.'))
        child?.kill()
        return
      }
      acceptLine(receiveBuffer.subarray(0, newline))
      receiveBuffer = receiveBuffer.subarray(newline + 1)
    }
  }

  function start(): Child {
    if (closed) throw new Error('AI Bridge host is shut down.')
    if (child) return child
    // A new explicit call may start a fresh sidecar. Pending calls were already
    // rejected and are never replayed after an uncertain external effect.
    failed = undefined
    if (!options.userData || !options.integrationDir || !options.pythonExecutable || options.pythonExecutable.includes('\0')) {
      throw new Error('AI Bridge host requires trusted process paths.')
    }
    const processChild = spawnProcess(options.pythonExecutable, options.pythonArgs ?? ['-u', '-m', 'ai_bridge.parallax_service'], {
      cwd: options.integrationDir,
      env: safePythonEnv(options.userData, localToken),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
    }) as Child
    child = processChild
    processChild.stdout.on('data', (chunk: Buffer) => { if (child === processChild) onStdout(chunk) })
    processChild.stderr.on('data', () => { /* Never forward provider or credential diagnostics to the renderer. */ })
    processChild.on('error', () => { if (child === processChild) fail(new Error('AI Bridge sidecar could not start.')) })
    processChild.on('exit', () => { if (child === processChild) fail(new Error('AI Bridge sidecar exited.')) })
    return processChild
  }

  async function call(method: ProviderBridgeMethod, ...args: unknown[]): Promise<unknown> {
    if (method === 'oauth_set_cli_refresh_writeback' &&
        (args.length !== 2 || typeof args[0] !== 'string' || !args[0].trim() || args[0].length > 100 || typeof args[1] !== 'boolean')) {
      throw new Error('Invalid OAuth CLI refresh writeback configuration.')
    }
    const processChild = start()
    if (pending.size >= MAX_PENDING) throw new Error('AI Bridge request limit reached.')
    const id = ++nextId
    const line = Buffer.from(JSON.stringify({ id, method, args }) + '\n', 'utf8')
    if (line.length > MAX_LINE_BYTES) throw new Error('AI Bridge request exceeded the size limit.')
    const result = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('AI Bridge request timed out.'))
      }, method === 'review_synthesize' ? Math.max(requestTimeoutMs, 90_000) : requestTimeoutMs)
      pending.set(id, { resolve, reject, timer })
    })
    if (!processChild.stdin.write(line)) await once(processChild.stdin, 'drain')
    return result
  }

  async function startProxy(): Promise<{ baseUrl: string }> {
    const result = await call('start_proxy') as { ok?: unknown; port?: unknown; base_url?: unknown }
    if (result.ok !== true || !Number.isInteger(result.port) || typeof result.base_url !== 'string') {
      throw new Error('AI Bridge did not return a valid local gateway endpoint.')
    }
    const endpoint = new URL(result.base_url)
    if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' || endpoint.port !== String(result.port)) {
      throw new Error('AI Bridge returned an endpoint outside the local gateway contract.')
    }
    return { baseUrl: endpoint.href.replace(/\/$/, '') }
  }

  async function stopProxy(): Promise<void> {
    if (!child || failed || closed) return
    await call('stop_proxy')
  }

  async function desktopTargets(): Promise<unknown> {
    return call('desktop_targets')
  }

  async function connectDesktopTarget(target: DesktopTargetId): Promise<unknown> {
    return call('desktop_target_connect', target)
  }

  async function disconnectDesktopTarget(target: DesktopTargetId): Promise<unknown> {
    return call('desktop_target_disconnect', target)
  }

  async function activateDesktopTarget(target: DesktopTargetId, mode: 'bridge' | 'original'): Promise<unknown> {
    return call('desktop_target_activate', target, mode)
  }

  async function setOAuthCliRefreshWriteback(provider: string, enabled: boolean): Promise<unknown> {
    return call('oauth_set_cli_refresh_writeback', provider, enabled)
  }

  async function completeChat(request: ChatRequest): Promise<{ content: string; usage?: unknown }> {
    if (!request || typeof request.providerName !== 'string' || request.providerName.length > 100 ||
        typeof request.modelId !== 'string' || request.modelId.length > 300 ||
        !['chat', 'openai', 'responses', 'anthropic'].includes(request.protocol) ||
        !Array.isArray(request.messages) || request.messages.length < 1 || request.messages.length > 256 ||
        !request.options || typeof request.options !== 'object') {
      throw new Error('Invalid provider completion request.')
    }
    const messages = request.messages.map((message: any) => {
      if (!message || typeof message !== 'object' || Array.isArray(message) ||
          !['system', 'developer', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') {
        throw new Error('Provider messages must contain plain text roles and content.')
      }
      return { role: message.role === 'developer' ? 'system' : message.role, content: message.content }
    })
    const maxTokens = Number.isInteger(request.options.maxTokens) ? Math.min(8192, Math.max(1, Number(request.options.maxTokens))) : 4096
    const protocol = request.protocol
    const isResponses = protocol === 'responses'
    const isAnthropic = protocol === 'anthropic'
    const system = messages.filter(message => message.role === 'system').map(message => message.content).join('\n')
    const conversation = messages.filter(message => message.role !== 'system')
    const body = JSON.stringify(isResponses
      ? { model: request.modelId, input: conversation.map(message => ({ role: message.role, content: [{ type: 'input_text', text: message.content }] })), max_output_tokens: maxTokens, store: false, ...(system ? { instructions: system } : {}) }
      : isAnthropic
        ? { model: request.modelId, messages: conversation, max_tokens: maxTokens, ...(system ? { system } : {}) }
        : { model: request.modelId, messages, max_tokens: maxTokens })
    if (Buffer.byteLength(body, 'utf8') > 1_048_576) throw new Error('Provider completion request exceeded the size limit.')
    const controller = new AbortController()
    const parent = request.options.signal as AbortSignal | undefined
    if (parent?.aborted) throw Object.assign(new Error('Provider completion cancelled.'), { name: 'AbortError' })
    const onAbort = () => controller.abort()
    parent?.addEventListener('abort', onAbort, { once: true })
    const timeoutMs = Number.isInteger(request.options.timeoutMs) ? Math.min(300_000, Math.max(1, Number(request.options.timeoutMs))) : 120_000
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      // Startup is part of the request deadline. A late startup must never dispatch
      // a completion after the caller has cancelled or the deadline has elapsed.
      const endpoint = await new Promise<{baseUrl:string}>((resolve, reject) => {
        const aborted = () => reject(new Error('Provider startup cancelled.'))
        controller.signal.addEventListener('abort', aborted, {once:true})
        if (controller.signal.aborted) aborted()
        startProxy().then(resolve, reject).finally(() => controller.signal.removeEventListener('abort', aborted))
      })
      controller.signal.throwIfAborted()
      const path = isResponses ? '/responses' : isAnthropic ? '/messages' : '/chat/completions'
      let response: globalThis.Response
      try {
        response = await fetch(`${endpoint.baseUrl}${path}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${localToken}`, 'content-type': 'application/json', 'x-ai-bridge-provider': request.providerName,
            ...(isAnthropic ? { 'anthropic-version': '2023-06-01' } : {}) },
          body,
          signal: controller.signal,
          redirect: 'error',
        })
      } catch {
        if (parent?.aborted) throw Object.assign(new Error('Provider completion cancelled.'), { name: 'AbortError' })
        if (controller.signal.aborted) throw Object.assign(new Error('Provider completion timed out.'), { status: 408 })
        throw new Error('Provider bridge request failed.')
      }
      const reader = response.body?.getReader()
      if (!reader) throw Object.assign(new Error('Provider returned no response body.'), { status: response.status })
      const chunks: Buffer[] = []
      let size = 0
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > 2 * 1024 * 1024) throw new Error('Provider response exceeded the size limit.')
          chunks.push(Buffer.from(value))
        }
      } finally { reader.releaseLock() }
      const text = Buffer.concat(chunks).toString('utf8')
      if (!response.ok) throw Object.assign(new Error('Provider request failed.'), { status: response.status })
      let result: Record<string, any>
      try { result = JSON.parse(text) } catch { throw new Error('Provider returned invalid completion JSON.') }
      const content = isResponses
        ? (typeof result.output_text === 'string' ? result.output_text : result.output?.flatMap((item: any) => item.content || []).filter((part: any) => part.type === 'output_text').map((part: any) => part.text).join(''))
        : isAnthropic ? result.content?.filter((part: any) => part.type === 'text').map((part: any) => part.text).join('')
          : result?.choices?.[0]?.message?.content
      if (typeof content !== 'string' || content.length > 1_048_576) throw new Error('Provider returned an invalid completion.')
      return { content, ...(result.usage && typeof result.usage === 'object' ? { usage: result.usage } : {}) }
    } catch (error) {
      if (parent?.aborted) throw Object.assign(new Error('Provider completion cancelled.'), { name: 'AbortError' })
      if (controller.signal.aborted) throw Object.assign(new Error('Provider completion timed out.'), { status: 408 })
      throw error
    } finally {
      clearTimeout(timer)
      parent?.removeEventListener('abort', onAbort)
    }
  }

  function beginOAuth(provider: string): Promise<unknown> {
    return call('oauth_begin', provider)
  }

  function cancelOAuth(state: string): Promise<unknown> {
    return call('oauth_cancel', state)
  }

  return {
    call,
    completeChat,
    startProxy,
    stopProxy,
    desktopTargets,
    connectDesktopTarget,
    disconnectDesktopTarget,
    activateDesktopTarget,
    setOAuthCliRefreshWriteback,
    beginOAuth,
    cancelOAuth,
    proxyCredential: () => `Bearer ${localToken}`,
    async shutdown() {
      if (closed) return
      if (child && !failed) {
        try { await call('stop_proxy') } catch { /* process exit remains the final cleanup boundary */ }
      }
      closed = true
      const processChild = child
      if (!processChild) return
      processChild.stdin.end()
      const exited = once(processChild, 'exit').then(() => true, () => true)
      if (await Promise.race([exited, new Promise<boolean>(resolve => setTimeout(() => resolve(false), 2000))])) return
      processChild.kill()
      await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))])
    },
  }
}
