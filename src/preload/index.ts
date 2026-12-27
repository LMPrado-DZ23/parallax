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
  Dz23Project,
  Dz23ProjectInspection,
  Dz23WorkspaceSearchResult,
  Dz23AcpMissionStartRequest,
  Dz23AcpProfileDto,
  Dz23AcpProfileImportResult,
  Dz23AcpRoutingMetadataDto,
  Dz23AcpRoutingMetadataInput,
  Dz23ContextHandoffExportResult,
  PortableContextInspection,
  Dz23MemoryErasurePreview,
  Dz23MemoryErasureResult,
  Dz23MissionList,
  Dz23MissionStartReconciliation,
  Dz23MissionStatus,
  Dz23PendingMissionStart,
  Dz23ProviderMissionStartRequest,
  ParallaxBridge,
  ProviderBridgeMethod,
  DesktopTargetActivationResult,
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
  dz23Projects: {
    list: () => ipcRenderer.invoke('dz23:projects:list') as Promise<Dz23Project[]>,
    pick: () => ipcRenderer.invoke('dz23:projects:pick') as Promise<Dz23Project | null>,
    inspect: (projectId) => ipcRenderer.invoke('dz23:projects:inspect', projectId) as Promise<Dz23ProjectInspection>,
    search: (projectId, query, regex, maxResults) => ipcRenderer.invoke('dz23:projects:search', projectId, query, regex, maxResults) as Promise<Dz23WorkspaceSearchResult>,
  },
  dz23Missions: {
    exportHandoff: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:handoff-export', projectId, missionId) as Promise<{status:'saved';path:string}|{status:'cancelled'}>,
    exportPortableContext: (projectId, missionId, format) => ipcRenderer.invoke('dz23:missions:export-context', projectId, missionId, format) as Promise<Dz23ContextHandoffExportResult>,
    inspectPortableContext: () => ipcRenderer.invoke('dz23:missions:inspect-context') as Promise<PortableContextInspection>,
    previewMemoryErasure: (projectId) => ipcRenderer.invoke('dz23:missions:memory-erasure-preview', projectId) as Promise<Dz23MemoryErasurePreview>,
    confirmMemoryErasure: (projectId) => ipcRenderer.invoke('dz23:missions:memory-erasure-confirm', projectId) as Promise<Dz23MemoryErasureResult>,
    list: (projectId, limit, cursor) => ipcRenderer.invoke('dz23:missions:list', projectId, limit, cursor) as Promise<Dz23MissionList>,
    status: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:status', projectId, missionId) as Promise<Dz23MissionStatus>,
    canResumeAcp: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:can-resume-acp', projectId, missionId) as Promise<boolean>,
    exportProposals: (projectId, missionId, expectedDigest) => ipcRenderer.invoke('dz23:missions:export-proposals', projectId, missionId, expectedDigest) as Promise<{status:'saved';path:string}|{status:'canceled'}>,
    discardProposals: (projectId, missionId, expectedDigest) => ipcRenderer.invoke('dz23:missions:discard-proposals', projectId, missionId, expectedDigest) as Promise<{discarded:boolean;replayed:boolean;proposal_digest:string;files:string[];runtime_cleanup_confirmed:boolean}>,
    startProvider: (request: Dz23ProviderMissionStartRequest) => ipcRenderer.invoke('dz23:missions:start-provider', request) as Promise<import('../shared/bridge').Dz23ProviderMissionStartResult>,
    startAcp: (request: Dz23AcpMissionStartRequest) => ipcRenderer.invoke('dz23:missions:start-acp', request) as Promise<import('../shared/bridge').Dz23AcpMissionStartResult>,
    cancel: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:cancel', projectId, missionId) as Promise<Record<string, unknown>>,
    pause: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:pause', projectId, missionId) as Promise<Record<string, unknown>>,
    resume: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:resume', projectId, missionId) as Promise<{status:'cancelled'}|{status:'resumed';project_id:string;mission_id:string;job_id:string;job_status:string}>,
    pendingStarts: (projectId) => ipcRenderer.invoke('dz23:missions:pending-starts', projectId) as Promise<Dz23PendingMissionStart[]>,
    reconcileStart: (projectId, missionId) => ipcRenderer.invoke('dz23:missions:reconcile-start', projectId, missionId) as Promise<Dz23MissionStartReconciliation>,
  },
  dz23AcpProfiles: {
    verifySelection: (profileIds: string[]) => ipcRenderer.invoke('dz23:acp-profiles:verify-selection', {profileIds}) as Promise<{ready: boolean; checks: Array<{profileId: string; ready: boolean}>; detail: string}>,
    list: () => ipcRenderer.invoke('dz23:acp-profiles:list') as Promise<Dz23AcpProfileDto[]>,
    importProfile: () => ipcRenderer.invoke('dz23:acp-profiles:import') as Promise<Dz23AcpProfileImportResult>,
    remove: (profileId) => ipcRenderer.invoke('dz23:acp-profiles:remove', profileId) as Promise<boolean>,
    routingMetadata: () => ipcRenderer.invoke('dz23:acp-routing-metadata:list') as Promise<Dz23AcpRoutingMetadataDto[]>,
    setRoutingMetadata: (input: Dz23AcpRoutingMetadataInput) => ipcRenderer.invoke('dz23:acp-routing-metadata:set', input) as Promise<Dz23AcpRoutingMetadataDto | { cancelled: true }>,
    removeRoutingMetadata: (profileId) => ipcRenderer.invoke('dz23:acp-routing-metadata:remove', profileId) as Promise<boolean>,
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
    activateDesktopTarget: (target: 'claude_code' | 'claude_desktop' | 'codex', mode: 'bridge' | 'original') => ipcRenderer.invoke('provider-bridge:desktop-target-activate', target, mode) as Promise<DesktopTargetActivationResult>,
  },
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  file: {
    saveMarkdown: (name, content) => ipcRenderer.invoke('file:saveMarkdown', name, content),
  },
}

contextBridge.exposeInMainWorld('parallax', bridge)
// Dedicated desktop-only channel. Main validates sender and projection.
contextBridge.exposeInMainWorld('parallaxHistoryState', {
  invalidate: (): boolean => ipcRenderer.sendSync('conversation-history:state', null) === true,
  registerReader: (reader: (id: string) => unknown): void => {
    ipcRenderer.removeAllListeners('conversation-history:read-live')
    ipcRenderer.on('conversation-history:read-live', (_event, requestId: string, id: string) => {
      let value: unknown = null
      try { value = reader(id) } catch { /* unavailable */ }
      ipcRenderer.send('conversation-history:response', requestId, value)
    })
  },
})
