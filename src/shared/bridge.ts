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

export type ProviderBridgeMethod = 'state' | 'catalog' | 'presets' | 'provider_detail' | 'add_provider' | 'add_oauth_provider' | 'remove_provider' | 'set_active_model' | 'oauth_status'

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
  /** Local DZ23 tools, gated by a user-selected workspace and main-process scopes. */
  agentRuntime?: {
    status(): Promise<{ connected: boolean; busy: boolean; workspace: AgentRuntimeWorkspace | null }>
    tools(): Promise<AgentRuntimeTool[]>
    selectWorkspace(): Promise<AgentRuntimeWorkspace | null>
    callTool(name: string, args: Record<string, unknown>): Promise<AgentRuntimeCallResult>
    missions(): Promise<AgentRuntimeCallResult>
    missionStatus(missionId: string): Promise<AgentRuntimeCallResult>
    missionJobStatus(missionId: string, jobId: string): Promise<AgentRuntimeCallResult>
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
  }
  file?: {
    saveMarkdown(name: string, content: string): Promise<{ status: 'saved'; path: string } | { status: 'canceled' }>
  }
  openExternal(url: string): Promise<void>
}
