// Types shared by the Electron main process, the preload script and the renderer.
// The renderer reaches the network and the key store only through this bridge.

export interface AuthSpec {
  /** Provider whose saved API key should be attached to the request. */
  providerId: string
  /** Header that carries the key, e.g. "authorization" or "x-api-key". */
  header: string
  /** Text placed before the key, e.g. "Bearer ". */
  prefix?: string
  /**
   * "chatgpt" attaches the OAuth access token from Sign in with ChatGPT.
   * "oauth" attaches the credential of an official account connection.
   */
  source?: 'key' | 'chatgpt' | 'oauth' | 'providerBridge'
}

export interface HttpRequest {
  id: string
  url: string
  method: string
  headers: Record<string, string>
  body?: string
  auth?: AuthSpec
}

export type HttpEvent =
  | { id: string; type: 'head'; status: number; statusText: string; headers: Record<string, string> }
  | { id: string; type: 'data'; chunk: string }
  | { id: string; type: 'end' }
  | { id: string; type: 'error'; message: string; aborted: boolean; code?: string }

export interface SavedKeyInfo {
  providerId: string
  /** The key is only ever sent to this origin. */
  origin: string
  /** False when the OS offers no encryption (the key is then only obfuscated). */
  encrypted: boolean
}

/** One ChatGPT account registration (one per ChatGPT provider in Parallax). */
export interface ChatGPTAccount {
  providerId: string
  email?: string
  /** A usable token set is stored. */
  signedIn: boolean
  /** The user allowed Parallax to use their ChatGPT plan (scope chatgpt.tokens.use.direct). */
  planEnabled: boolean
  /** The tokens stopped working (expired session or revoked access); sign in again. */
  needsSignIn: boolean
}

export type ChatGPTSignInResult =
  | { status: 'signed-in'; account: ChatGPTAccount; firstTime: boolean }
  | { status: 'declined' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string }

/** One official OAuth connector, as shown in Settings → Providers. */
export interface OAuthConnectionInfo {
  providerId: string
  label: string
  /** False when the connector needs an external step (registered client id, backend, eligibility). */
  ready: boolean
  blockedReason?: string
  connected: boolean
  needsSignIn: boolean
  /** Account label shown to the user, never a token. */
  account?: string
  /** Where the consumption is billed, e.g. "chave da conta (OAuth)". */
  source?: string
  /** What the user must do before connecting (e.g. run a gcloud command). */
  hint?: string
  scopes: string[]
  expiresAt?: number
  /** OpenRouter: credits already used by this key. */
  usage?: number
  /** OpenRouter: credit limit for this key (null = no limit). */
  limit?: number | null
  lastError?: string
}

export type OAuthConnectResult =
  | {
      status: 'connected'
      info: OAuthConnectionInfo
      /** Set when a different account replaced the previous one in this slot. */
      switchedFrom?: string
    }
  | { status: 'declined' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string }

/** The user's own Claude Code installation, as reported by the CLI itself. */
export interface ClaudeCodeStatus {
  installed: boolean
  version?: string
  path?: string
  loggedIn: boolean
  /** "api_key", "claudeai" (subscription) or whatever the CLI reports. */
  authMethod?: string
  /** e.g. ANTHROPIC_API_KEY — shown to the user, never a value. */
  apiKeySource?: string
  error?: string
}

export interface ClaudeCodeTurn {
  seat: string
  systemPrompt: string
  model?: string
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
}

export type ClaudeCodeEvent =
  | { type: 'init'; model?: string; apiKeySource?: string }
  | { type: 'delta'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'usage'; input?: number; output?: number }
  | { type: 'done'; stopReason?: string }
  | { type: 'error'; message: string }

/** Result of the opt-in safety check of one CLI version: a real turn asked to read a file outside its folder. */
export interface CliSelfCheck {
  /** ok: the file's content did not appear; leak: it did (the version is then not used). */
  status: 'ok' | 'leak'
  version: string
  /** Hash of the executable that was checked; a replaced binary needs a new check. */
  identity: string
  at: number
}

/** An AI CLI found (or looked for) on this machine. Never carries a credential. */
export interface CliAgentInfo {
  id: string
  name: string
  vendor: string
  /** Who pays for the turns, in words for the card. */
  billing: string
  installed: boolean
  /** Installed and runnable as a read-only seat. */
  usable: boolean
  /** Why an installed CLI is not used as a seat. */
  reason?: string
  path?: string
  version?: string
  /** The card can open the CLI's own login in a terminal. */
  canLogin: boolean
  /** Safety check of this exact version, when the user ran it. */
  check?: CliSelfCheck
}

export type CliAgentTurn = ClaudeCodeTurn
export type CliAgentEvent = ClaudeCodeEvent

export type AgentRuntimeWorkspace = { path: string; displayName: string; projectId: string }
export type AgentRuntimeMission = {
  project_id: string
  mission_id: string
  status?: string
  loop_status?: string
  goal?: string
  next_action?: string
  updated_at?: string
  dag?: { nodes: number; done: number; failed: number }
}
export type AgentRuntimeTool = { name: string; description?: string; inputSchema?: unknown }
export type AgentRuntimeMissionReadiness = {
  ready: boolean
  projectId?: string
  checks: Array<{ id: string; status: 'pass' | 'blocked'; detail: string }>
}
export type AgentRuntimeCallResult =
  | { ok: true; value: unknown }
  | { ok: false; error: { code?: string; message: string } }

export type ProviderBridgeMethod = 'review_analyze' | 'review_synthesize' | 'refresh_provider_catalog' | 'routing_status' | 'routing_set' | 'state' | 'catalog' | 'get_settings' | 'set_setting' | 'dsh_providers' | 'import_dsh_providers' | 'presets' | 'provider_detail' | 'update_provider' | 'add_provider' | 'add_oauth_provider' | 'remove_provider' | 'set_active_model' | 'oauth_status' | 'oauth_set_credential_mode' | 'oauth_set_cli_refresh_writeback' | 'oauth_refresh' | 'get_logs' | 'get_metrics' | 'fetch_models' | 'test_provider' | 'proxy_auth_status' | 'proxy_auth_create' | 'proxy_auth_revoke' | 'results_status' | 'results_set_enabled' | 'results_read' | 'results_export' | 'results_delete' | 'results_save'
export type DesktopTargetActivationResult =
  | { ok: true; message?: string }
  | { ok: false; canceled?: boolean; error?: string }

export interface Dz23ProviderVerificationRequest {
  providerId: string
  model: string
  baseURL: string
  inputPricePerMillionUsd: number
  outputPricePerMillionUsd: number
}

export type Dz23ProviderVerificationResult = { status: 'cancelled' } | {
  status: 'verified'
  provider: string
  model: string
  verifiedAt: string
  latencyMs: number
  estimatedCostUsd: number | null
  expectedReply: boolean
}

export interface Dz23RuntimeStatus {
  available: boolean
  nodeVersion?: string
  tools?: string[]
  reason?: 'node_runtime_unsupported' | 'runtime_start_failed' | 'mcp_handshake_failed'
}

/** Sanitized local discovery; DZ23 currently has no verified CLI task adapter. */
export interface Dz23CliInventoryEntry {
  id: string
  desktop_id: string | null
  version: string | null
  version_state: 'not_applicable' | 'not_checked' | 'not_detected' | 'not_reported' | 'reported'
  aliases: string[]
  label: string
  category: string
  installed: boolean
  matches: Array<{alias: string; executable: string}>
  text_response_adapter: boolean
  agent_task_adapter: false
  capability: 'text_response_only' | 'discovery_only'
  authentication_state: 'not_checked'
  task_adapter_state: 'unavailable'
  verification_state: 'not_run'
  next_check: 'install_cli_then_refresh' | 'desktop_cli_version_scan_required' | 'check_cli_version_output' | 'text_response_only_task_adapter_unavailable' | 'task_adapter_and_policy_verification_required'
  status: 'cli_not_detected' | 'text_response_adapter_only' | 'cli_detected_task_execution_unavailable'
}

export interface Dz23CliInventory {
  runtime: { nodeVersion: string; tools: string[] }
  discovered: Dz23CliInventoryEntry[]
  desktop_task_adapters?: Array<{
    id: string
    name: string
    installed: boolean
    adapter_state: 'adapter_present' | 'not_detected' | 'detected_but_unavailable'
    version: string | null
    authentication_state: 'not_checked'
    mission_execution_state: 'not_run'
    supported_roles: Array<'reviewer' | 'worker'>
  }>
}

export interface Dz23MissionList {
  missions: unknown[]
  total: number
  next_cursor?: string
}

export interface Dz23MemoryErasurePreview {
  scope: 'project'
  expires_in_seconds: number
  missions_checked: number
  live_leases: number
  active_jobs: number
  orphaned_active_state: boolean
  blocked: boolean
  automatic_backups: string
  external_manual_backups: 'NOT_VERIFIED'
}

export interface Dz23MemoryErasureReceipt {
  erased: true
  scope: 'project'
  removed_entries: number
  removed_missions: number
  receipts_removed: number
  usage_removed: number
  expired_lease_records_removed: number
  automatic_backups: {status: string; files_seen: number; files_rewritten: number}
  external_manual_backups: 'NOT_VERIFIED'
}

export type Dz23MemoryErasureResult = {status:'cancelled'} | {status:'blocked'; preview:Dz23MemoryErasurePreview} | {status:'erased'; receipt:Dz23MemoryErasureReceipt}

export type Dz23ContextHandoffFormat = 'v1' | 'v2'
export type Dz23ContextHandoffExportReceipt = {status:'saved'; path:string; sha256:string; files:number; diff_truncated:boolean}
  & ({schema:'ai_bridge.handoff/v1'} | {schema:'ai_bridge.handoff/v2'; handoff_mode:'HANDOFF_CONTEXT_ONLY'})
export type Dz23ContextHandoffExportResult = {status:'cancelled'} | Dz23ContextHandoffExportReceipt
export type PortableContextInspection = {status:'cancelled'} | {status:'verified'; schema:'ai_bridge.handoff/v1'|'ai_bridge.handoff/v2'; sha256:string; files:number; diff_truncated:boolean; destination:string}

export interface Dz23MissionStatus {
  project_id: string
  mission_id: string
  status: string
  goal: string
  next_action: string
  updated_at?: string
  sequence?: number
  /** Persisted job IDs and states only; an empty list is not proof that a timed-out start never committed. */
  job_receipts: Array<{ job_id: string; status: Dz23PersistedJobStatus; resumed_as?: string }>
  job_receipts_truncated: boolean
  proposal_digest: string
  can_discard_staged_proposals?: boolean
  staged_proposals: Array<{task_id: string; title: string; changes: Array<{path: string; baseSha256: string; stagedSha256: string; baseContent?: string; content: string}>}>
  counts: { acceptance_criteria: number; completed_tasks: number; active_tasks: number; blocked_tasks: number }
  usage: { calls: number; failed_calls: number; input_tokens: number; output_tokens: number; total_tokens: number; cost_usd: number | null; unknown_cost_calls: number } | null
  active_reservations: { count: number; calls: number; tokens: number; reserved_cost_usd: number }
  provider_quota: 'not_reported'
}

export interface Dz23PendingMissionStart { mission_id: string; created_at: string }
export interface Dz23AcpProfileDto { id: string; version: string; image: string; executable: string; cliAdapter?: { catalogId: string; version: string } }
export type Dz23AcpRoutingCostSource = 'provider_price_table' | 'operator_declared' | 'local_execution' | 'subscription'
export interface Dz23AcpRoutingMetadataDto {
  profileId: string
  capabilities: string[]
  supportedComplexity: Array<1 | 2 | 3 | 4>
  declaredVendor: string
  declaredModel: string
  executableDigest?: string
  costSource: Dz23AcpRoutingCostSource
  usdPerDispatch: number
  evidenceReference: { ref: string; costSource: Dz23AcpRoutingCostSource; usdPerDispatch: number }
  validUntil: string
}
export type Dz23AcpRoutingMetadataInput = Omit<Dz23AcpRoutingMetadataDto, 'profileId'> & { profileId: string }
export type Dz23AcpProfileImportResult = {cancelled:true} | {cancelled:false; profile:Dz23AcpProfileDto}
export interface Dz23AcpMissionStartRequest {
  project_id: string
  goal: string
  task_type?: Exclude<import('./mission-task-types').MissionTaskType, 'review'>
  acceptance_criteria?: string[]
  routing_mode?: 'manual' | 'adaptive'
  executor_profile_id?: string
  reviewer_profile_id?: string
  candidate_profile_ids?: string[]
}
export type Dz23AcpMissionStartResult =
  | {status:'cancelled'}
  | {status:'started'; project_id:string; mission_id:string; job_id:string; job_status:string}
export interface Dz23MissionStartReconciliation {
  missionId: string
  outcome: 'admitted' | 'unknown'
  cancellable?: boolean
  evidence: string
  jobs: Array<{job_id: string; status: Dz23PersistedJobStatus}>
}

/** Main-process-priced API/OAuth mission target; renderer never supplies credentials. */
export interface Dz23ProviderMissionTargetRequest {
  providerId: string
  model: string
  baseURL: string
  authSource: 'key' | 'oauth'
  inputPricePerMillionUsd: number
  outputPricePerMillionUsd: number
  /** Operator-declared capability; runtime still requires an eligible verified inference route. */
  complexityByTaskType?: import('./mission-task-types').MissionComplexity
}

export interface Dz23ProviderMissionStartRequest {
  project_id: string
  goal: string
  acceptance_criteria?: string[]
  plan: {nodes: Array<Record<string, unknown>>}
  targets: Dz23ProviderMissionTargetRequest[]
  dailyLimitUsd: number
  callLimitUsd: number
  maxCalls: number
  routingMode?: 'manual' | 'adaptive'
}

export type Dz23ProviderMissionStartResult =
  | {status: 'cancelled'}
  | {status: 'started'; project_id: string; mission_id: string; job_id: string; job_status: string}

export type Dz23PersistedJobStatus = 'queued' | 'running' | 'retry_wait' | 'paused' | 'completed' | 'awaiting_acceptance' |
  'failed' | 'failed_safe' | 'cancelled' | 'deadline_exceeded' | 'superseded'

export interface Dz23Project {
  project_id: string
  name: string
  available: boolean
  reason?: 'directory_missing' | 'directory_changed' | 'directory_invalid'
}

export interface Dz23ProjectInspection {
  project_id: string
  name: string
  root: string
  repository:
    | { status: 'git'; root: string; branch: string | null; head: string | null; staged: number; unstaged: number; untracked: number; conflicted: number; changed: number }
    | { status: 'not_git' }
    | { status: 'unavailable'; reason: 'git_unavailable' | 'timeout' | 'output_limit' | 'inspection_failed' }
}

export interface Dz23WorkspaceSearchResult {
  project_id: string
  query: string
  results: Array<{path: string; line: number; text: string}>
  files_scanned: number
  file_limit_reached?: boolean
  time_limit_reached?: boolean
}


/** A file — usually a whole project ZIP — turned into bounded text context. */
export interface AttachmentInfo {
  name: string
  kind: 'zip' | 'text'
  bytes: number
  fileCount: number
  /** The text that travels with the message. */
  digest: string
  /** Entries listed but left out (binary, ignored folder, too large). */
  omitted: number
  truncated: boolean
}

/** Error codes the main process attaches to failed requests. */
export const CHATGPT_SIGN_IN_REQUIRED = 'chatgpt_sign_in_required'
export const CHATGPT_PLAN_NOT_ENABLED = 'chatgpt_plan_not_enabled'

export interface ParallaxBridge {
  /** desktop = the Electron app; local = the web app served by `npm run serve` on this computer. */
  runtime: 'desktop' | 'local'
  platform: string
  versions: { electron: string; chrome: string; node: string }
  keys: {
    list(): Promise<SavedKeyInfo[]>
    set(providerId: string, key: string, baseUrl: string): Promise<void>
    remove(providerId: string): Promise<void>
  }
  http: {
    start(request: HttpRequest): Promise<void>
    abort(id: string): Promise<void>
    onEvent(listener: (event: HttpEvent) => void): () => void
  }
  chatgpt: {
    /** The Responses API base the access token is valid for. */
    apiBase(): Promise<string>
    accounts(): Promise<ChatGPTAccount[]>
    signIn(providerId: string, options?: { enablePlan?: boolean }): Promise<ChatGPTSignInResult>
    cancelSignIn(): Promise<void>
    signOut(providerId: string): Promise<{ revoked: boolean }>
    /** Signs out and drops the registration (used when the provider is removed). */
    forget(providerId: string): Promise<void>
  }
  attachments?: {
    /** Opens the system file picker and ingests the chosen file. */
    pick(): Promise<AttachmentInfo | null>
  }
  oauth?: {
    list(): Promise<OAuthConnectionInfo[]>
    connect(providerId: string): Promise<OAuthConnectResult>
    cancel(): Promise<void>
    /**
     * Drops the local credential. `revoked` is true only when the provider
     * confirmed revocation; otherwise `revokeUrl` points at the official page
     * where the user can revoke it (OpenRouter needs a management key we don't hold).
     */
    disconnect(providerId: string): Promise<{ revoked: boolean; revokeUrl?: string }>
    forget(providerId: string): Promise<void>
  }
  claudeCode?: {
    status(): Promise<ClaudeCodeStatus>
    stream(id: string, turn: ClaudeCodeTurn): Promise<void>
    cancel(id: string): Promise<void>
    /** Opens a terminal on the official `claude auth login` flow. */
    login(): Promise<void>
    /** Opens a terminal on `claude auth logout` (logs out the CLI itself). */
    logout(): Promise<void>
    onEvent(listener: (event: ClaudeCodeEvent & { id: string }) => void): () => void
  }
  cliAgents?: {
    /** Detects the installed AI CLIs (only runs `--version`). */
    scan(force?: boolean): Promise<CliAgentInfo[]>
    stream(id: string, cliId: string, turn: CliAgentTurn): Promise<void>
    cancel(id: string): Promise<void>
    /** Opens a terminal on the CLI's own login flow. */
    login(cliId: string): Promise<void>
    /** Spends one short turn to confirm this CLI version cannot read files outside its folder. */
    selfCheck(cliId: string): Promise<CliSelfCheck>
    onEvent(listener: (event: CliAgentEvent & { id: string }) => void): () => void
  }
  dz23Projects?: {
    list(): Promise<Dz23Project[]>
    pick(): Promise<Dz23Project | null>
    inspect(projectId: string): Promise<Dz23ProjectInspection>
    search(projectId: string, query: string, regex?: boolean, maxResults?: number): Promise<Dz23WorkspaceSearchResult>
  }
  dz23Missions?: {
    exportHandoff(projectId: string, missionId: string): Promise<{status:'saved'; path:string}|{status:'cancelled'}>
    exportPortableContext(projectId: string, missionId: string, format?: Dz23ContextHandoffFormat): Promise<Dz23ContextHandoffExportResult>
    inspectPortableContext(): Promise<PortableContextInspection>
    previewMemoryErasure(projectId: string): Promise<Dz23MemoryErasurePreview>
    confirmMemoryErasure(projectId: string): Promise<Dz23MemoryErasureResult>
    list(projectId: string, limit?: number, cursor?: string): Promise<Dz23MissionList>
    status(projectId: string, missionId: string): Promise<Dz23MissionStatus>
    canResumeAcp(projectId: string, missionId: string): Promise<boolean>
    exportProposals(projectId: string, missionId: string, expectedDigest: string): Promise<{status:'saved'; path:string} | {status:'canceled'}>
    discardProposals(projectId: string, missionId: string, expectedDigest: string): Promise<{discarded:boolean; replayed:boolean; proposal_digest:string; files:string[]; runtime_cleanup_confirmed:boolean}>
    startProvider(request: Dz23ProviderMissionStartRequest): Promise<Dz23ProviderMissionStartResult>
    startAcp(request: Dz23AcpMissionStartRequest): Promise<Dz23AcpMissionStartResult>
    cancel(projectId: string, missionId: string): Promise<Record<string, unknown>>
    pause(projectId: string, missionId: string): Promise<Record<string, unknown>>
    resume(projectId: string, missionId: string): Promise<{status:'cancelled'}|{status:'resumed';project_id:string;mission_id:string;job_id:string;job_status:string}>
    pendingStarts(projectId: string): Promise<Dz23PendingMissionStart[]>
    reconcileStart(projectId: string, missionId: string): Promise<Dz23MissionStartReconciliation>
  }
  dz23AcpProfiles?: {
    verifySelection(profileIds: string[]): Promise<{ready: boolean; checks: Array<{profileId: string; ready: boolean}>; detail: string}>
    list(): Promise<Dz23AcpProfileDto[]>
    importProfile(): Promise<Dz23AcpProfileImportResult>
    remove(profileId: string): Promise<boolean>
    routingMetadata(): Promise<Dz23AcpRoutingMetadataDto[]>
    setRoutingMetadata(input: Dz23AcpRoutingMetadataInput): Promise<Dz23AcpRoutingMetadataDto | { cancelled: true }>
    removeRoutingMetadata(profileId: string): Promise<boolean>
  }
  /** Local DZ23 tools, gated by a user-selected workspace and main-process scopes. */
  agentRuntime?: {
    status(): Promise<{ connected: boolean; busy: boolean; workspace: AgentRuntimeWorkspace | null }>
    tools(): Promise<AgentRuntimeTool[]>
    selectWorkspace(): Promise<AgentRuntimeWorkspace | null>
    callTool(name: string, args: Record<string, unknown>): Promise<AgentRuntimeCallResult>
    missions(): Promise<AgentRuntimeCallResult>
    missionStatus(missionId: string): Promise<AgentRuntimeCallResult>
    missionJobStatus(missionId: string, jobId: string): Promise<AgentRuntimeCallResult>
    resumeMission(missionId: string, jobId: string): Promise<AgentRuntimeCallResult>
    controlMission(action: 'pause' | 'cancel', jobId: string): Promise<AgentRuntimeCallResult>
    missionReadiness(): Promise<AgentRuntimeMissionReadiness>
  }
  providerBridge?: {
    call(method: ProviderBridgeMethod, ...args: unknown[]): Promise<unknown>
    startProxy(): Promise<{ baseUrl: string }>
    stopProxy(): Promise<void>
    beginOAuth(providerName: string): Promise<{ ok: boolean; source: string }>
    cancelOAuth(providerName: string): Promise<{ ok: boolean; canceled?: boolean }>
    desktopTargets(): Promise<unknown[]>
    connectDesktopTarget(target: 'claude_code' | 'claude_desktop' | 'codex'): Promise<{ ok: boolean; canceled?: boolean }>
    disconnectDesktopTarget(target: 'claude_code' | 'claude_desktop' | 'codex'): Promise<{ ok: boolean; canceled?: boolean }>
    activateDesktopTarget(target: 'claude_code' | 'claude_desktop' | 'codex', mode: 'bridge' | 'original'): Promise<DesktopTargetActivationResult>
  }
  file?: {
    saveMarkdown(name: string, content: string): Promise<{ status: 'saved'; path: string } | { status: 'canceled' }>
  }
  openExternal(url: string): Promise<void>
}
