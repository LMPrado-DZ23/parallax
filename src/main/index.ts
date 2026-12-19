import { realpath, stat, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { basename, isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  BrowserWindow,
  Menu,
  app,
  ipcMain,
  nativeTheme,
  net,
  safeStorage,
  shell,
  dialog,
  type OpenDialogOptions,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type WebContents,
} from 'electron'
import type { AgentRuntimeCallResult, AgentRuntimeWorkspace, HttpEvent, HttpRequest } from '../shared/bridge'
import { KeyStore, prepareUpstream } from './backend'
import { ChatGPTAuth, ChatGPTError, OPENAI_API_BASE, OPENAI_ISSUER, type Sealed } from './chatgpt'
import { ingestFile } from './attachments'
import { OAuthConnections, defaultConnectors } from './oauth'
import { ClaudeCode } from './claude-code'
import { CliAgents, childEnv, definitionFor, systemTool } from './cli-agents'
import { createSecretStream, sanitizeExternal } from './redact'
import { isTrustedRendererUrl } from './trust'
import { sealWith, unsealWith } from './seal'
import { createAgentRuntimeHost } from './agent-runtime-host'
import { registerAgentRuntimeMissionIpc } from './agent-runtime-ipc'
import { createAgentRuntimeProvider, type AgentRuntimeBridgeProfile } from './agent-runtime-provider'
import { createProviderBridgeHost, type DesktopTargetId, type ProviderBridgeMethod } from './provider-bridge-host'
import { validateProviderAuthorizeUrl } from './provider-oauth-url'

// Test seams are development-only. In a packaged build an inherited
// VITE_DEV_SERVER_URL would make the app render (and trust) a foreign origin
// with the whole preload bridge, so the seams are ignored there.
const testSeams: string[] = []
if (app.isPackaged) {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('PARALLAX_') || key === 'VITE_DEV_SERVER_URL') {
      testSeams.push(key)
      delete process.env[key]
    }
  }
}
const devServerUrl = process.env.VITE_DEV_SERVER_URL
const REPO_URL = 'https://github.com/Houchen181/parallax'

// Lets tests and screenshot runs use a throwaway profile.
if (process.env.PARALLAX_USER_DATA) app.setPath('userData', process.env.PARALLAX_USER_DATA)

// ---------------------------------------------------------------------------
// API keys: encrypted with the OS (DPAPI on Windows) and bound to one origin,
// so a key saved for api.openai.com can never be attached to another host.
// ---------------------------------------------------------------------------

let keys: KeyStore

function seal(plain: string): Sealed {
  return sealWith(safeStorage, plain)
}

function unseal(stored: Sealed): string {
  return unsealWith(safeStorage, stored)
}

// ---------------------------------------------------------------------------
// Sign in with ChatGPT (plan usage). The PARALLAX_CHATGPT_* variables point it
// at a local mock server for tests; they are never set in normal use.
// ---------------------------------------------------------------------------

let chatgpt: ChatGPTAuth
let oauth: OAuthConnections
type AgentRuntimeHost = ReturnType<typeof createAgentRuntimeHost>
let agentRuntimeHost: AgentRuntimeHost | null = null
let agentRuntimeWorkspace: AgentRuntimeWorkspace | null = null
let agentRuntimeBusy = false
const AGENT_RUNTIME_GRANT = 'workspace-review'
const AGENT_RUNTIME_TOOLS = ['workspace_read', 'workspace_search', 'git_readonly', 'list_models', 'routing_explain', 'cost_estimate', 'mission_list', 'mission_status', 'mission_status_job', 'mission_pause', 'mission_cancel']
let providerBridgeHost: ReturnType<typeof createProviderBridgeHost> | null = null
const PROVIDER_BRIDGE_METHODS = new Set<ProviderBridgeMethod>([
  'state', 'catalog', 'presets', 'provider_detail', 'add_provider', 'add_oauth_provider', 'remove_provider', 'set_active_model', 'oauth_status',
])
const PROVIDER_BRIDGE_DESKTOP_TARGETS = new Set<DesktopTargetId>(['claude_code', 'claude_desktop', 'codex'])
const AI_BRIDGE_PROVIDER_ID = 'ai-bridge-gateway'
const pendingProviderOAuth = new Map<string, string>()

function ensureProviderBridgeHost() {
  if (!providerBridgeHost) {
    const packagedBridge = join(process.resourcesPath, 'ai-bridge', 'ParallaxProviderBridge.exe')
    providerBridgeHost = createProviderBridgeHost({
      userData: app.getPath('userData'),
      integrationDir: app.isPackaged ? join(process.resourcesPath, 'ai-bridge') : join(app.getAppPath(), 'integrations', 'provider-bridge'),
      pythonExecutable: app.isPackaged ? packagedBridge : (process.platform === 'win32' ? 'python' : 'python3'),
      pythonArgs: app.isPackaged ? [] : undefined,
    })
  }
  return providerBridgeHost
}

function runtimeProjectId(workspacePath: string): string {
  const normalized = process.platform === 'win32' ? workspacePath.toLowerCase() : workspacePath
  return `parallax_${createHash('sha256').update(normalized).digest('hex').slice(0, 24)}`
}
const claudeCode = new ClaudeCode()
const cliAgents = new CliAgents(undefined, undefined, { sweepLeftovers: true, checksFile: join(app.getPath('userData'), 'cli-checks.json') })

function createChatGPTAuth(): ChatGPTAuth {
  const fetchViaElectron = ((input: string | URL | Request, init?: RequestInit) =>
    net.fetch(typeof input === 'string' ? input : input instanceof URL ? input.href : input, init)) as typeof fetch
  return new ChatGPTAuth({
    dataDir: app.getPath('userData'),
    seal,
    unseal,
    appName: 'Parallax',
    issuer: process.env.PARALLAX_CHATGPT_ISSUER || OPENAI_ISSUER,
    apiBase: process.env.PARALLAX_CHATGPT_API || OPENAI_API_BASE,
    fetch: fetchViaElectron,
    openUrl:
      process.env.PARALLAX_CHATGPT_OPEN === 'fetch'
        ? async (url) => {
            await fetch(url)
          }
        : (url) => shell.openExternal(url),
  })
}

/**
 * Official account connections (OpenRouter today; the others stay blocked until
 * a client id and, where required, an authorized backend exist).
 */
function createOAuthConnections(): OAuthConnections {
  const fetchViaElectron = ((input: string | URL | Request, init?: RequestInit) =>
    net.fetch(typeof input === 'string' ? input : input instanceof URL ? input.href : input, init)) as typeof fetch
  return new OAuthConnections(
    {
      dataDir: app.getPath('userData'),
      seal,
      unseal,
      fetch: fetchViaElectron,
      openUrl:
        process.env.PARALLAX_OAUTH_OPEN === 'fetch'
          ? async (url) => {
              await fetch(url)
            }
          : (url) => shell.openExternal(url),
    },
    defaultConnectors(),
  )
}

// ---------------------------------------------------------------------------
// IPC: only our own renderer may call these.
// ---------------------------------------------------------------------------

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  return isTrustedRendererUrl(event.senderFrame?.url ?? '', devServerUrl, join(__dirname, '../renderer/index.html'))
}

function handle(channel: string, fn: (event: IpcMainInvokeEvent, ...args: never[]) => unknown) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) throw new Error('Chamada IPC bloqueada de uma página não confiável')
    return fn(event, ...(args as never[]))
  })
}

function registerIpc() {
  handle('keys:list', () => keys.list())
  handle('keys:set', (_event, providerId: string, key: string, baseUrl: string) => keys.set(providerId, key, baseUrl))
  handle('keys:remove', (_event, providerId: string) => keys.remove(providerId))

  handle('http:start', (event, request: HttpRequest) => {
    const controller = new AbortController()
    inflight.set(request.id, controller)
    void runRequest(event.sender, request, controller)
  })

  handle('http:abort', (_event, id: string) => {
    inflight.get(id)?.abort()
  })

  handle('shell:openExternal', (_event, url: string) => openExternalSafe(url))

  // Save a synthesis as Markdown: the path is chosen in the system dialog.
  handle('file:saveMarkdown', async (event, name: string, content: string) => {
    const options = {
      title: 'Salvar síntese',
      buttonLabel: 'Salvar',
      defaultPath: join(app.getPath('documents'), name.replace(/[\\/:*?"<>|]/g, '-')),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    }
    // Anchor to our window: a parentless dialog can open behind the app.
    const window = BrowserWindow.fromWebContents(event.sender)
    const choice = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    if (choice.canceled || !choice.filePath) return { status: 'canceled' as const }
    await writeFile(choice.filePath, content, 'utf8')
    return { status: 'saved' as const, path: choice.filePath }
  })

  handle('chatgpt:apiBase', () => chatgpt.apiBaseUrl)
  handle('chatgpt:accounts', () => chatgpt.accounts())
  handle('chatgpt:signIn', async (_event, providerId: string, options?: { enablePlan?: boolean }) => {
    const result = await chatgpt.signIn(providerId, options)
    // The user finished in the browser; bring Parallax back to the front.
    if (mainWindow && !process.env.PARALLAX_HIDDEN) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
    return result
  })
  handle('chatgpt:cancelSignIn', () => chatgpt.cancelSignIn())
  handle('chatgpt:signOut', (_event, providerId: string) => chatgpt.signOut(providerId))
  handle('chatgpt:forget', (_event, providerId: string) => chatgpt.forget(providerId))

  handle('oauth:list', () => oauth.list())
  handle('oauth:connect', async (_event, providerId: string) => {
    const result = await oauth.signIn(providerId)
    // The user authorized in the browser; bring Parallax back to the front.
    if (result.status === 'connected' && mainWindow && !process.env.PARALLAX_HIDDEN) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
    return result
  })
  handle('oauth:cancel', () => oauth.cancel())
  handle('oauth:disconnect', (_event, providerId: string) => oauth.disconnect(providerId))
  handle('oauth:forget', (_event, providerId: string) => oauth.forget(providerId))

  // Claude Code: the user's own binary, run as a child process. Parallax never
  // reads its credentials; it only relays what the CLI streams back.
  handle('claude:status', () => claudeCode.status())
  handle('claude:stream', (event, id: string, turn: Parameters<typeof claudeCode.stream>[1]) => {
    void claudeCode.stream(id, turn, (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send('claude:event', { id, ...payload })
    })
  })
  handle('claude:cancel', (_event, id: string) => claudeCode.cancel(id))
  handle('claude:login', () => openClaudeTerminal('auth login'))
  handle('claude:logout', () => openClaudeTerminal('auth logout'))

  // Other AI CLIs: same model as Claude Code. Detection only runs `--version`;
  // a turn runs the CLI read-only in an empty temporary folder.
  handle('cli:scan', (_event, force?: boolean) => cliAgents.scan(force === true))
  handle('cli:stream', (event, id: string, cliId: string, turn: Parameters<typeof cliAgents.stream>[2]) => {
    void cliAgents.stream(id, cliId, turn, (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send('cli:event', { id, ...payload })
    })
  })
  handle('cli:cancel', (_event, id: string) => cliAgents.cancel(id))
  handle('cli:selfcheck', (_event, cliId: string) => cliAgents.selfCheck(cliId))
  handle('cli:login', async (_event, cliId: string) => {
    // Only a CLI whose installed version passed the read-only check opens a login.
    const info = (await cliAgents.scan()).find((c) => c.id === cliId)
    if (!info?.usable || !info.canLogin) throw new Error('Esta CLI não está liberada para uso no Parallax.')
    await openCliLogin(cliId)
  })

  // DZ23 runtime: the only initial grant is read-only access to the directory
  // the user explicitly selected. Provider and CLI credentials are not passed.
  handle('agent-runtime:status', () => ({
    connected: Boolean(agentRuntimeHost),
    busy: agentRuntimeBusy,
    workspace: agentRuntimeWorkspace,
  }))
  handle('agent-runtime:tools', () => agentRuntimeHost?.listTools() ?? [])
  registerAgentRuntimeMissionIpc(handle, {
    getHost: () => agentRuntimeHost,
    getWorkspace: () => agentRuntimeWorkspace,
    grantId: AGENT_RUNTIME_GRANT,
    acquire: () => {
      if (agentRuntimeBusy) throw new Error('Outra operação do runtime já está em andamento.')
      agentRuntimeBusy = true
    },
    release: () => { agentRuntimeBusy = false },
    getMissionReadiness: () => {
      const toolNames = new Set(agentRuntimeHost?.listTools().map((tool: { name: string }) => tool.name) ?? [])
      const hasMissionDispatch = toolNames.has('mission_start') && toolNames.has('mission_resume')
      const hasAcpExecutorInjection = agentRuntimeHost?.hasAcpExecutorInjection() === true
      const checks = [
          {id: 'workspace', status: 'pass' as const, detail: 'Workspace selecionado e autorizado pelo processo principal.'},
          {id: 'acp_executor_injection', status: hasAcpExecutorInjection ? 'pass' as const : 'blocked' as const,
            detail: hasAcpExecutorInjection ? 'Callback ACP fornecido pela composição principal; isto não comprova que exista perfil de runtime operacional.' : 'O Electron ainda não injeta um callback ACP confiável na composição do runtime.'},
          {id: 'acp_executor', status: 'blocked' as const, detail: 'Nenhum perfil ACP real foi verificado e associado ao executor do Electron.'},
          {id: 'process_isolation', status: 'blocked' as const, detail: 'A integração Electron não comprovou isolamento de filesystem e rede para um processo ACP real.'},
          {id: 'cost_bound', status: 'blocked' as const, detail: 'Não há limite finito de custo vinculado à execução; provedores OAuth/API podem gerar cobrança ou consumo de cota.'},
          {id: 'dispatch_permission', status: hasMissionDispatch ? 'pass' as const : 'blocked' as const,
            detail: hasMissionDispatch ? 'As ferramentas de despacho estão autorizadas.' : 'mission_start e mission_resume permanecem bloqueadas pela política do runtime.'},
      ]
      return {
        ready: checks.every(check => check.status === 'pass'),
        checks,
      }
    },
  })
  handle('agent-runtime:select-workspace', async (event) => {
    if (agentRuntimeBusy) throw new Error('Aguarde a operação atual terminar antes de trocar o workspace.')
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: 'Autorizar workspace para inspeção',
      buttonLabel: 'Autorizar workspace',
      properties: ['openDirectory'],
    }
    const choice = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (choice.canceled || !choice.filePaths[0]) return null
    const workspacePath = await realpath(choice.filePaths[0])
    if (!(await stat(workspacePath)).isDirectory()) throw new Error('O caminho selecionado não é uma pasta.')
    const bridgeState = await ensureProviderBridgeHost().call('state') as { providers?: AgentRuntimeBridgeProfile[] }
    const profiles = Array.isArray(bridgeState?.providers) ? bridgeState.providers : []
    const runtimeProvider = createAgentRuntimeProvider(profiles, request => ensureProviderBridgeHost().completeChat(request))
    const projectId = runtimeProjectId(workspacePath)
    const next = createAgentRuntimeHost({
      userData: app.getPath('userData'),
      providerAdapter: runtimeProvider,
      grants: {
        [AGENT_RUNTIME_GRANT]: {
          scopes: ['workspace:read', 'git:read', 'provider:discover', 'memory:read', 'memory:write', 'mission:control'],
          projectIds: [projectId],
          workspaceRoots: [workspacePath],
          tools: AGENT_RUNTIME_TOOLS,
        },
      },
    })
    await next.init()
    try {
      const initialized = await next.initializeProject(AGENT_RUNTIME_GRANT, {
        project_id: projectId,
        workspace: workspacePath,
        repository: workspacePath,
      })
      if (initialized?.ok === false) throw new Error('Project initialization failed')
    } catch {
      await next.shutdown()
      throw new Error('Não foi possível preparar a memória do projeto para o runtime de agentes.')
    }
    const previous = agentRuntimeHost
    agentRuntimeHost = next
    agentRuntimeWorkspace = { path: workspacePath, displayName: basename(workspacePath) || workspacePath, projectId }
    if (previous) await previous.shutdown()
    return agentRuntimeWorkspace
  })
  handle('agent-runtime:call-tool', async (_event, name: string, args: Record<string, unknown>): Promise<AgentRuntimeCallResult> => {
    if (!agentRuntimeHost || !agentRuntimeWorkspace) throw new Error('Selecione um workspace antes de executar ferramentas.')
    if (agentRuntimeBusy) throw new Error('Outra operação do runtime já está em andamento.')
    const tool = agentRuntimeHost.listTools().find((candidate: { name: string }) => candidate.name === name)
    if (!tool) throw new Error('A ferramenta não está autorizada para o workspace atual.')
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Os argumentos devem ser um objeto.')
    agentRuntimeBusy = true
    try {
      const result = await agentRuntimeHost.executeTool(name, args, AGENT_RUNTIME_GRANT)
      if (result?.ok === false) {
        const error = result.error as { code?: unknown; message?: unknown }
        return { ok: false, error: {
          ...(typeof error?.code === 'string' ? { code: error.code } : {}),
          message: typeof error?.message === 'string' ? error.message.slice(0, 1000) : 'A ferramenta retornou um erro.',
        } }
      }
      return { ok: true, value: result?.value }
    } finally {
      agentRuntimeBusy = false
    }
  })

  handle('provider-bridge:call', async (_event, method: ProviderBridgeMethod, args: unknown[]) => {
    if (typeof method !== 'string' || !PROVIDER_BRIDGE_METHODS.has(method)) {
      throw new Error('Operação do gateway não autorizada.')
    }
    if (!Array.isArray(args) || args.length > 2) throw new Error('Argumentos inválidos para a operação do gateway.')
    if (method === 'add_provider') {
      const provider = args[0]
      if (!provider || typeof provider !== 'object' || Array.isArray(provider)) throw new Error('Configuração do provedor inválida.')
      const p = provider as Record<string, unknown>
      const stringFields = ['name', 'base_url', 'api_key', 'models_raw', 'protocol', 'env_key']
      for (const field of stringFields) {
        if (p[field] !== undefined && (typeof p[field] !== 'string' || p[field].length > (field === 'api_key' ? 16_384 : 32_768))) {
          throw new Error(`Campo inválido: ${field}.`)
        }
      }
      if (p.auth !== undefined && (!p.auth || typeof p.auth !== 'object' || Array.isArray(p.auth))) throw new Error('Configuração OAuth inválida.')
    } else if (method === 'set_active_model' || method === 'provider_detail' || method === 'remove_provider' || method === 'oauth_status') {
      if (typeof args[0] !== 'string' || args[0].length > 512) throw new Error('Identificador de provedor/modelo inválido.')
    } else if (method === 'add_oauth_provider') {
      if (typeof args[0] !== 'string' || !['codex', 'claude', 'gemini'].includes(args[0])) throw new Error('Perfil OAuth não autorizado.')
    } else if (args.length !== 0) {
      throw new Error('Esta operação não aceita argumentos.')
    }
    if (method === 'remove_provider' && typeof args[0] === 'string') {
      const state = pendingProviderOAuth.get(args[0])
      if (state) {
        pendingProviderOAuth.delete(args[0])
        await ensureProviderBridgeHost().cancelOAuth(state)
      }
    }
    const result = await ensureProviderBridgeHost().call(method, ...args)
    if (method === 'state' && result && typeof result === 'object' && Array.isArray((result as { providers?: unknown }).providers)) {
      agentRuntimeHost?.refreshProviderProfiles((result as { providers: AgentRuntimeBridgeProfile[] }).providers)
    }
    return result
  })
  handle('provider-bridge:begin-oauth', async (_event, providerName: unknown) => {
    if (typeof providerName !== 'string' || providerName.length < 1 || providerName.length > 100) throw new Error('Nome do provedor OAuth inválido.')
    const previous = pendingProviderOAuth.get(providerName)
    if (previous) {
      pendingProviderOAuth.delete(providerName)
      await ensureProviderBridgeHost().cancelOAuth(previous)
    }
    const begun = await ensureProviderBridgeHost().beginOAuth(providerName) as Record<string, unknown>
    if (begun?.ok !== true || typeof begun.url !== 'string' || typeof begun.state !== 'string' || typeof begun.source !== 'string') {
      throw new Error(typeof begun?.error === 'string' ? begun.error : 'O provedor não iniciou um login OAuth válido.')
    }
    try {
      await shell.openExternal(validateProviderAuthorizeUrl(begun.source, begun.url))
    } catch (error) {
      await ensureProviderBridgeHost().cancelOAuth(begun.state)
      throw error
    }
    pendingProviderOAuth.set(providerName, begun.state)
    return { ok: true, source: begun.source }
  })
  handle('provider-bridge:cancel-oauth', async (_event, providerName: unknown) => {
    if (typeof providerName !== 'string' || providerName.length > 100) throw new Error('Nome do provedor OAuth inválido.')
    const state = pendingProviderOAuth.get(providerName)
    if (!state) return { ok: true, canceled: false }
    pendingProviderOAuth.delete(providerName)
    return ensureProviderBridgeHost().cancelOAuth(state)
  })
  handle('provider-bridge:start-proxy', async () => {
    return ensureProviderBridgeHost().startProxy()
  })
  handle('provider-bridge:stop-proxy', () => providerBridgeHost?.stopProxy())
  handle('provider-bridge:desktop-targets', async () => {
    const result = await ensureProviderBridgeHost().desktopTargets() as { ok?: unknown; targets?: unknown }
    if (result?.ok !== true || !Array.isArray(result.targets)) throw new Error('Não foi possível consultar os destinos de desktop.')
    return result.targets
  })
  handle('provider-bridge:desktop-target-connect', async (event, target: unknown) => {
    if (typeof target !== 'string' || !PROVIDER_BRIDGE_DESKTOP_TARGETS.has(target as DesktopTargetId)) throw new Error('Destino de desktop não autorizado.')
    const targetName = target === 'claude_code' ? 'Claude Code' : target === 'claude_desktop' ? 'Claude Desktop' : 'Codex Desktop'
    const window = BrowserWindow.fromWebContents(event.sender)
    const response = window
      ? await dialog.showMessageBox(window, {
        type: 'warning', buttons: ['Cancelar', 'Conectar'], defaultId: 0, cancelId: 0,
        title: `Conectar ${targetName} ao gateway local`,
        message: `O Parallax vai alterar a configuração do ${targetName} para usar o gateway local.`,
        detail: 'A alteração é feita no perfil local do aplicativo. O serviço cria uma cópia de segurança e oferece restauração ao desconectar. Prossiga apenas se reconhecer o aplicativo e quiser compartilhar com ele os provedores configurados no gateway.',
      })
      : { response: 0 }
    if (response.response !== 1) return { ok: false, canceled: true }
    const result = await ensureProviderBridgeHost().connectDesktopTarget(target as DesktopTargetId) as { ok?: unknown; error?: unknown }
    if (result?.ok !== true) throw new Error(typeof result?.error === 'string' ? result.error : 'Não foi possível conectar o aplicativo.')
    return { ok: true }
  })
  handle('provider-bridge:desktop-target-disconnect', async (event, target: unknown) => {
    if (typeof target !== 'string' || !PROVIDER_BRIDGE_DESKTOP_TARGETS.has(target as DesktopTargetId)) throw new Error('Destino de desktop não autorizado.')
    const targetName = target === 'claude_code' ? 'Claude Code' : target === 'claude_desktop' ? 'Claude Desktop' : 'Codex Desktop'
    const window = BrowserWindow.fromWebContents(event.sender)
    const response = window
      ? await dialog.showMessageBox(window, {
        type: 'warning', buttons: ['Cancelar', 'Restaurar'], defaultId: 0, cancelId: 0,
        title: `Restaurar configuração do ${targetName}`,
        message: `O Parallax vai restaurar a cópia de segurança da configuração do ${targetName}.`,
        detail: 'As alterações feitas nessa configuração depois da conexão podem ser substituídas pela cópia de segurança.',
      })
      : { response: 0 }
    if (response.response !== 1) return { ok: false, canceled: true }
    const result = await ensureProviderBridgeHost().disconnectDesktopTarget(target as DesktopTargetId) as { ok?: unknown; error?: unknown }
    if (result?.ok !== true) throw new Error(typeof result?.error === 'string' ? result.error : 'Não foi possível restaurar a configuração original.')
    return { ok: true }
  })

  // Attachments: the file is chosen by the user in the system dialog, so the
  // renderer never names a path. The result is text, never the raw archive.
  handle('attachments:pick', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: 'Anexar projeto',
      buttonLabel: 'Anexar',
      properties: ['openFile'],
      filters: [
        { name: 'Projeto (.zip) ou arquivo de texto', extensions: ['zip', 'txt', 'md', 'json', 'ts', 'tsx', 'js', 'py', 'go', 'rs', 'java', 'rb', 'php', 'cs', 'html', 'css', 'sql', 'yml', 'yaml', 'sh'] },
        { name: 'Todos os arquivos', extensions: ['*'] }
      ]
    }
    const choice = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    if (choice.canceled || choice.filePaths.length === 0) return null
    try {
      return await ingestFile(choice.filePaths[0])
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  })
}

// ---------------------------------------------------------------------------
// Streaming HTTP on behalf of the renderer. Requests run here so that keys stay
// in the main process and providers without browser CORS support still work.
// ---------------------------------------------------------------------------

const inflight = new Map<string, AbortController>()

async function runRequest(sender: WebContents, request: HttpRequest, controller: AbortController) {
  const send = (event: HttpEvent) => {
    if (!sender.isDestroyed()) sender.send('http:event', event)
  }
  try {
    let targetRequest = request
    let bridgeCredential: { providerId: string; origin: string; token: string } | undefined
    if (request.auth?.source === 'providerBridge') {
      if (request.auth.providerId !== AI_BRIDGE_PROVIDER_ID) throw new Error('Provedor de gateway local não autorizado.')
      const submitted = new URL(request.url)
      if (submitted.protocol !== 'http:' || submitted.hostname !== '127.0.0.1' || !submitted.pathname.startsWith('/v1/')) {
        throw new Error('O gateway integrado só pode acessar o caminho loopback de API previsto.')
      }
      const host = ensureProviderBridgeHost()
      const endpoint = await host.startProxy()
      const canonical = new URL(endpoint.baseUrl)
      submitted.protocol = canonical.protocol
      submitted.hostname = canonical.hostname
      submitted.port = canonical.port
      targetRequest = { ...request, url: submitted.href }
      bridgeCredential = { providerId: AI_BRIDGE_PROVIDER_ID, origin: canonical.origin, token: host.proxyCredential().slice('Bearer '.length) }
    }
    const { url, init, secret } = await prepareUpstream(targetRequest, keys, chatgpt, oauth, bridgeCredential)
    const response = await net.fetch(url, { ...init, signal: controller.signal })
    // The credential we just sent: a hostile provider may echo it back in a
    // header or in the body, in a format the generic redactor would miss.
    const sentAuth = String((init.headers as Record<string, string> | undefined)?.authorization ?? '')
    const usedSecret = (secret ?? sentAuth.replace(/^Bearer\s+/i, '')).trim()
    const responseHeaders: Record<string, string> = {}
    response.headers.forEach((value, name) => {
      // Never forward response cookies or echoed credentials.
      if (/^(set-cookie|authorization|proxy-authorization|x-api-key|api-key)$/i.test(name)) return
      responseHeaders[name] = value
    })
    send({
      id: request.id,
      type: 'head',
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    })

    // A connection that the provider no longer accepts must stop pretending to
    // work: mark it for reconnection instead of showing raw 401 forever.
    if ((response.status === 401 || response.status === 403) && request.auth?.source === 'oauth') {
      void oauth.markNeedsSignIn(
        request.auth.providerId,
        `O provedor recusou a credencial (${response.status}). Reconecte a conta em Configurações → Provedores.`,
      )
    }

    if (response.body) {
      // Error bodies are provider text: redact before the renderer sees them.
      if (response.status >= 400) {
        const raw = await response.text()
        const withoutSecret = usedSecret ? raw.split(usedSecret).join('[redacted]') : raw
        send({ id: request.id, type: 'data', chunk: sanitizeExternal(withoutSecret, 800) })
        send({ id: request.id, type: 'end' })
        return
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      // Never emit a tail that could be the start of the credential, so a value
      // split across chunks can never be reassembled in the renderer.
      const stream = createSecretStream((chunk) => send({ id: request.id, type: 'data', chunk }), usedSecret)
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        if (chunk) stream.push(chunk)
      }
      const tail = decoder.decode()
      if (tail) stream.push(tail)
      stream.flush()
    }
    send({ id: request.id, type: 'end' })
  } catch (err) {
    send({
      id: request.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
      aborted: controller.signal.aborted,
      code: err instanceof ChatGPTError ? err.code : undefined,
    })
  } finally {
    inflight.delete(request.id)
  }
}

async function openExternalSafe(url: string) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      await shell.openExternal(parsed.href)
    }
  } catch {
    // Ignore malformed URLs.
  }
}

/** Opens a terminal on another CLI's own login (or its interactive start, where it logs in). */
function openCliLogin(cliId: string): Promise<void> {
  const def = typeof cliId === 'string' ? definitionFor(cliId) : undefined
  if (!def || def.unusableReason || !Array.isArray(def.loginArgs)) throw new Error('Esta CLI não tem login pelo Parallax.')
  const launch = cliAgents.launchFor(def.id)
  if (!launch) throw new Error(`A ${def.name} não foi encontrada nesta máquina.`)
  const parts = [launch.command, ...launch.prefix, ...def.loginArgs]
  // Paths come from PATH and shims: refuse anything that could break out of the
  // command line handed to the terminal.
  if (!isAbsolute(launch.command) || !existsSync(launch.command) || parts.some((part) => /["'`$;&|<>^%\n\r]/.test(part) || (process.platform !== 'win32' && part.includes('\\')))) {
    throw new Error(`O caminho da ${def.name} não é seguro para abrir um terminal. Faça o login dela manualmente.`)
  }
  // The login terminal gets the same filtered environment as the CLI's turns:
  // no other providers' keys, tokens or agent sockets.
  return openTerminal(`Parallax — ${def.name}`, parts.map((part) => `"${part}"`).join(' '), childEnv(def, process.env, { terminal: true }))
}

/**
 * Opens a terminal running `line` (already quoted and validated by the caller).
 * On Windows the command line goes to cmd.exe verbatim: Node's default escaping
 * (\") is not understood by cmd, and `/k ""a" "b""` keeps the inner quotes.
 */
/** Quotes one value for a POSIX shell command line. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/**
 * Opens a terminal running `line` and resolves once it started, or rejects if
 * the terminal program could not be run (so the card can say so).
 */
function openTerminal(title: string, line: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  let child: ReturnType<typeof spawn>
  if (process.platform === 'win32') {
    const cmd = systemTool('cmd.exe')
    child = spawn(cmd, ['/d', '/c', `start "${title}" "${cmd}" /k "${line}"`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      windowsVerbatimArguments: true,
      env,
    })
  } else if (process.platform === 'darwin') {
    // Terminal.app runs the script with its own environment, not osascript's:
    // `env -i` rebuilds exactly the filtered one inside the new window.
    const filtered = env === process.env ? line : `/usr/bin/env -i -- ${Object.entries(env)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => shellQuote(`${name}=${value}`))
      .join(' ')} ${line}`
    const script = filtered.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    child = spawn('osascript', ['-e', `tell application "Terminal" to do script "${script}"`], { detached: true, stdio: 'ignore', env })
  } else {
    child = spawn('x-terminal-emulator', ['-e', 'sh', '-c', line], { detached: true, stdio: 'ignore', env })
  }
  return new Promise((resolve, reject) => {
    child.once('error', (err) => reject(new Error(`Não foi possível abrir o terminal: ${err.message}`)))
    if (process.platform === 'darwin') {
      // osascript fails with a non-zero code when Terminal refuses (e.g. Automation permission denied).
      // A permission prompt left unanswered must not hold the call forever.
      const timer = setTimeout(() => {
        child.unref()
        reject(new Error('O Terminal não respondeu. Confira se o macOS está pedindo permissão de Automação para o Parallax.'))
      }, 60_000)
      child.once('exit', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error('O macOS não deixou abrir o Terminal. Permita o Parallax em Ajustes → Privacidade → Automação.'))
      })
      return
    }
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/**
 * Opens a real terminal on the CLI's own auth command so the user finishes the
 * official flow there. Parallax never sees the credentials.
 */
function openClaudeTerminal(command: string): Promise<void> {
  const found = claudeCode.detect()
  if (!found) throw new Error('Claude Code não encontrado nesta máquina.')
  // The path came from PATH/env: never let a crafted name break out of the
  // terminal command we hand to the shell.
  if (!isAbsolute(found.path) || !existsSync(found.path) || /["'`$;&|<>^%\n\r]/.test(found.path)) {
    throw new Error('O caminho do Claude Code não é seguro para abrir um terminal. Rode `claude auth login` manualmente.')
  }
  return openTerminal('Parallax — Claude Code', `"${found.path}" ${command}`)
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 860,
    minHeight: 560,
    title: 'Parallax',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#212121' : '#ffffff',
    icon: app.isPackaged ? undefined : join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })
  mainWindow = win

  win.once('ready-to-show', () => {
    if (!process.env.PARALLAX_CAPTURE && !process.env.PARALLAX_HIDDEN) win.show()
  })

  // Links in model output open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalSafe(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL()
    if (url.split('#')[0] !== current.split('#')[0]) {
      event.preventDefault()
      void openExternalSafe(url)
    }
  })

  const query = process.env.PARALLAX_QUERY
  if (devServerUrl) {
    void win.loadURL(query ? `${devServerUrl}?${query}` : devServerUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), query ? { search: query } : undefined)
  }

  if (process.env.PARALLAX_CAPTURE) void captureAndQuit(win, process.env.PARALLAX_CAPTURE)

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
}

// Screenshot mode used to produce the README images: render offscreen, save, exit.
async function captureAndQuit(win: BrowserWindow, file: string) {
  const delay = Number(process.env.PARALLAX_CAPTURE_DELAY ?? 6000)
  await new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()))
  await new Promise((resolve) => setTimeout(resolve, delay))
  const image = await win.webContents.capturePage()
  await writeFile(file, image.toPNG())
  app.quit()
}

function buildMenu() {
  const template: MenuItemConstructorOptions[] = [
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'Ver',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Parallax no GitHub', click: () => void openExternalSafe(REPO_URL) },
        { label: 'Relatar um problema', click: () => void openExternalSafe(`${REPO_URL}/issues`) },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('io.github.houchen181.parallax')
    agentRuntimeHost = createAgentRuntimeHost({ userData: app.getPath('userData') })
    await agentRuntimeHost.init()
    keys = new KeyStore(join(app.getPath('userData'), 'api-keys.json'), seal, unseal)
    await keys.load()
    chatgpt = createChatGPTAuth()
    await chatgpt.load()
    oauth = createOAuthConnections()
    await oauth.load()
    registerIpc()
    buildMenu()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    claudeCode.cancelAll()
    cliAgents.cancelAll()
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    void agentRuntimeHost?.shutdown()
    agentRuntimeHost = null
    agentRuntimeWorkspace = null
    void providerBridgeHost?.shutdown()
    providerBridgeHost = null
  })
}
