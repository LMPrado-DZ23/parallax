import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AttachmentInfo,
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
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  file: {
    saveMarkdown: (name, content) => ipcRenderer.invoke('file:saveMarkdown', name, content),
  },
}

contextBridge.exposeInMainWorld('parallax', bridge)
