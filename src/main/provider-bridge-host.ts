import { randomBytes } from 'node:crypto'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'

const MAX_LINE_BYTES = 1_048_576
const MAX_PENDING = 32
const REQUEST_TIMEOUT_MS = 30_000

export type ProviderBridgeMethod =
  | 'ping'
  | 'state'
  | 'catalog'
  | 'presets'
  | 'provider_detail'
  | 'add_provider'
  | 'add_oauth_provider'
  | 'remove_provider'
  | 'set_active_model'
  | 'oauth_status'
  | 'oauth_begin'
  | 'oauth_cancel'
  | 'start_proxy'
  | 'stop_proxy'

type Response = { id: number; ok: true; result: unknown } | { id: number; ok: false; error?: { message?: string } }
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
type Child = ChildProcessWithoutNullStreams
type Options = {
  userData: string
  integrationDir: string
  pythonExecutable: string
  pythonArgs?: string[]
  spawnProcess?: typeof spawn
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
    if (failed) throw failed
    if (child) return child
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
    processChild.stdout.on('data', onStdout)
    processChild.stderr.on('data', () => { /* Never forward provider or credential diagnostics to the renderer. */ })
    processChild.on('error', () => fail(new Error('AI Bridge sidecar could not start.')))
    processChild.on('exit', () => fail(new Error('AI Bridge sidecar exited.')))
    return processChild
  }

  async function call(method: ProviderBridgeMethod, ...args: unknown[]): Promise<unknown> {
    const processChild = start()
    if (pending.size >= MAX_PENDING) throw new Error('AI Bridge request limit reached.')
    const id = ++nextId
    const line = Buffer.from(JSON.stringify({ id, method, args }) + '\n', 'utf8')
    if (line.length > MAX_LINE_BYTES) throw new Error('AI Bridge request exceeded the size limit.')
    const result = new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('AI Bridge request timed out.'))
      }, REQUEST_TIMEOUT_MS)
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

  function beginOAuth(provider: string): Promise<unknown> {
    return call('oauth_begin', provider)
  }

  function cancelOAuth(state: string): Promise<unknown> {
    return call('oauth_cancel', state)
  }

  return {
    call,
    startProxy,
    stopProxy,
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
