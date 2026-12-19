import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AttachmentInfo,
  AgentRuntimeCallResult,
  AgentRuntimeMissionReadiness,
  AgentRuntimeTool,
  AgentRuntimeWorkspace,
  ChatGPTAccount,
  ChatGPTSignInResult,
  HttpEvent,
  OAuthConnectResult,
  OAuthConnectionInfo,
  ClaudeCodeEvent,
  ClaudeCodeStatus,
  ClaudeCodeTurn,
  CliAgentEvent,
  CliAgentInfo,
  CliAgentTurn,
  ParallaxBridge,
  ProviderBridgeMethod,
  SavedKeyInfo
} from '../shared/bridge'

const bridge: ParallaxBridge = {
  runtime: 'desktop',
  platform: process.platform,
  versions: {
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
  },
  keys: {
    list: () => ipcRenderer.invoke('keys:list') as Promise<SavedKeyInfo[]>,
    set: (providerId, key, baseUrl) => ipcRenderer.invoke('keys:set', providerId, key, baseUrl),
    remove: (providerId) => ipcRenderer.invoke('keys:remove', providerId),
  },
  http: {
    start: (request) => ipcRenderer.invoke('http:start', request),
    abort: (id) => ipcRenderer.invoke('http:abort', id),
    onEvent: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: HttpEvent) => listener(payload)
      ipcRenderer.on('http:event', handler)
      return () => {
        ipcRenderer.removeListener('http:event', handler)
      }
    },
  },
  chatgpt: {
    apiBase: () => ipcRenderer.invoke('chatgpt:apiBase') as Promise<string>,
    accounts: () => ipcRenderer.invoke('chatgpt:accounts') as Promise<ChatGPTAccount[]>,
    signIn: (providerId, options) => ipcRenderer.invoke('chatgpt:signIn', providerId, options) as Promise<ChatGPTSignInResult>,
    cancelSignIn: () => ipcRenderer.invoke('chatgpt:cancelSignIn'),
    signOut: (providerId) => ipcRenderer.invoke('chatgpt:signOut', providerId) as Promise<{ revoked: boolean }>,
    forget: (providerId) => ipcRenderer.invoke('chatgpt:forget', providerId),
  },
  attachments: {
    pick: () => ipcRenderer.invoke('attachments:pick') as Promise<AttachmentInfo | null>,
  },
  oauth: {
    list: () => ipcRenderer.invoke('oauth:list') as Promise<OAuthConnectionInfo[]>,
    connect: (providerId) => ipcRenderer.invoke('oauth:connect', providerId) as Promise<OAuthConnectResult>,
    cancel: () => ipcRenderer.invoke('oauth:cancel'),
    disconnect: (providerId) => ipcRenderer.invoke('oauth:disconnect', providerId) as Promise<{ revoked: boolean }>,
    forget: (providerId) => ipcRenderer.invoke('oauth:forget', providerId),
  },
  claudeCode: {
    status: () => ipcRenderer.invoke('claude:status') as Promise<ClaudeCodeStatus>,
    stream: (id, turn) => ipcRenderer.invoke('claude:stream', id, turn as ClaudeCodeTurn),
    cancel: (id) => ipcRenderer.invoke('claude:cancel', id),
    login: () => ipcRenderer.invoke('claude:login'),
    logout: () => ipcRenderer.invoke('claude:logout'),
    onEvent: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: ClaudeCodeEvent & { id: string }) => listener(payload)
      ipcRenderer.on('claude:event', handler)
      return () => {
        ipcRenderer.removeListener('claude:event', handler)
      }
    },
  },
  cliAgents: {
    scan: (force) => ipcRenderer.invoke('cli:scan', force === true) as Promise<CliAgentInfo[]>,
    stream: (id, cliId, turn) => ipcRenderer.invoke('cli:stream', id, cliId, turn as CliAgentTurn),
    cancel: (id) => ipcRenderer.invoke('cli:cancel', id),
    login: (cliId) => ipcRenderer.invoke('cli:login', cliId),
    selfCheck: (cliId) => ipcRenderer.invoke('cli:selfcheck', cliId),
    onEvent: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: CliAgentEvent & { id: string }) => listener(payload)
      ipcRenderer.on('cli:event', handler)
      return () => {
        ipcRenderer.removeListener('cli:event', handler)
      }
    },
  },
  agentRuntime: {
    status: () => ipcRenderer.invoke('agent-runtime:status') as Promise<{ connected: boolean; busy: boolean; workspace: AgentRuntimeWorkspace | null }>,
    tools: () => ipcRenderer.invoke('agent-runtime:tools') as Promise<AgentRuntimeTool[]>,
    selectWorkspace: () => ipcRenderer.invoke('agent-runtime:select-workspace') as Promise<AgentRuntimeWorkspace | null>,
    callTool: (name, args) => ipcRenderer.invoke('agent-runtime:call-tool', name, args) as Promise<AgentRuntimeCallResult>,
    missions: () => ipcRenderer.invoke('agent-runtime:missions') as Promise<AgentRuntimeCallResult>,
    missionStatus: (missionId) => ipcRenderer.invoke('agent-runtime:mission-status', missionId) as Promise<AgentRuntimeCallResult>,
    missionJobStatus: (missionId, jobId) => ipcRenderer.invoke('agent-runtime:mission-job-status', missionId, jobId) as Promise<AgentRuntimeCallResult>,
    controlMission: (action, jobId) => ipcRenderer.invoke('agent-runtime:mission-control', action, jobId) as Promise<AgentRuntimeCallResult>,
    missionReadiness: () => ipcRenderer.invoke('agent-runtime:mission-readiness') as Promise<AgentRuntimeMissionReadiness>,
  },
  providerBridge: {
    call: (method: ProviderBridgeMethod, ...args: unknown[]) => ipcRenderer.invoke('provider-bridge:call', method, args),
    startProxy: () => ipcRenderer.invoke('provider-bridge:start-proxy') as Promise<{ baseUrl: string }>,
    stopProxy: () => ipcRenderer.invoke('provider-bridge:stop-proxy') as Promise<void>,
    beginOAuth: (providerName: string) => ipcRenderer.invoke('provider-bridge:begin-oauth', providerName) as Promise<{ ok: boolean; source: string }>,
    cancelOAuth: (providerName: string) => ipcRenderer.invoke('provider-bridge:cancel-oauth', providerName) as Promise<{ ok: boolean; canceled?: boolean }>,
    desktopTargets: () => ipcRenderer.invoke('provider-bridge:desktop-targets') as Promise<unknown[]>,
    connectDesktopTarget: (target: 'claude_code' | 'claude_desktop' | 'codex') => ipcRenderer.invoke('provider-bridge:desktop-target-connect', target) as Promise<{ ok: boolean; canceled?: boolean }>,
    disconnectDesktopTarget: (target: 'claude_code' | 'claude_desktop' | 'codex') => ipcRenderer.invoke('provider-bridge:desktop-target-disconnect', target) as Promise<{ ok: boolean; canceled?: boolean }>,
  },
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  file: {
    saveMarkdown: (name, content) => ipcRenderer.invoke('file:saveMarkdown', name, content),
  },
}

contextBridge.exposeInMainWorld('parallax', bridge)
