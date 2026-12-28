import { open, realpath, stat, writeFile } from 'node:fs/promises'
import { createDesktopConversationHistoryConsent } from './conversation-history-desktop'
import { bindConversationHistoryNavigation } from './conversation-history-navigation'
import { LiveConversationHistoryReader } from './conversation-history-live'
import { bindConversationHistoryIpc } from './conversation-history-ipc'
import { discardParallaxMissionProposals, getParallaxMissionStatus, listParallaxMissions, verifyParallaxModel } from './dz23-mcp'
import { startProviderGatewayForMissionTargets, startProviderGatewayForModel, type LocalProviderGateway } from './dz23-provider-gateway'
import { runDz23McpModelVerification } from './dz23-mcp-model-verification'
import { createDz23HealthCheckSession } from './dz23-mcp-health-check'
import { createDz23HealthCheckReceiptStore } from './dz23-mcp-health-check-receipts'
import { deriveDz23McpProviderMissionId, runDz23ProviderMissionAfterConsent, validateDz23ProviderMissionStart } from './dz23-mission-consent'
import { SharedAbortableFlights, BoundAbortableFlights } from './shared-abortable-flight'
import { runProviderBridgeOAuthModeIpc, runProviderBridgeCliWritebackIpc, type ProviderBridgeOAuthCredentialMode } from './provider-bridge-oauth-consent'
import { Dz23MissionRuntimeSession, missionStartIntentHash, stableJson } from './dz23-mission-runtime-session'
import { Dz23MissionIntentStore, assertResumableMissionIntent } from './dz23-mission-intent-store'
import { createOriginalMissionStart } from './dz23-original-mission-route'
import { nativeSwarmConsent, type ValidatedNativeSwarm } from './dz23-native-swarm-consent'
import { runOriginalAcpMission } from './dz23-original-acp-mission'
import { runRegisteredOriginalCliMission } from './dz23-original-cli-mission'
import { originalMissionDispatchPolicySchema, originalCliPolicySchema } from '../shared/original-mission-policy'
import { selectDistinctAcpProfiles } from './acp-profile-readiness'
import { findSelectedMissionJobOwner } from './dz23-mission-job-routing'
import { controlOwnedMissionJob } from './dz23-owned-mission-job-control'
import { Dz23MemoryErasureCoordinator } from './dz23-memory-erasure'
import { Dz23PatchValidationJobs } from './dz23-patch-validation-jobs'
import { parseCliUnifiedDiff } from './cli-patch-proposal'
import { readCliPatchBaseSnapshot } from './cli-patch-workspace'
import { CliPatchPreparations } from './cli-patch-preparations'
import { approvePreparedCliPatch } from './cli-patch-sandbox-approval'
import { resolveDz23Node } from './dz23-runtime'
import { Dz23AcpProfileCatalog } from './dz23-acp-profile-catalog'
import { AcpRoutingMetadataStore, validateAcpRoutingMetadataInput } from './dz23-acp-routing-metadata'
import { Dz23AcpMissionBindings } from './dz23-acp-mission-bindings'
import { deriveDz23McpAcpMissionId, validateDz23AcpMissionStartRequest } from './dz23-acp-mission-request'
import { selectAcpAdaptiveMissionRoutes, type AcpAdaptiveCandidateInput } from './dz23-acp-adaptive-route'
import { createAcpProfileVerifierProcess } from './dz23-acp-profile-verifier-process'
import { saveStagedProposalReviewBundle } from './dz23-proposal-export'
import { buildPortableContextHandoffFromWorkspace, CONTEXT_HANDOFF_MAX_BYTES, HANDOFF_CONTEXT_ONLY, inspectPortableContextHandoff, portableContextHandoffExportReceipt, selectedWorkspaceFiles, serializePortableContextHandoff } from './context-handoff'
import { spawn } from 'node:child_process'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { constants as fsConstants, existsSync } from 'node:fs'
import {
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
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
  type MessageBoxOptions,
} from 'electron'
import type { AgentRuntimeCallResult, AgentRuntimeWorkspace, Dz23Project, Dz23WorkspaceSearchResult, HttpEvent, HttpRequest } from '../shared/bridge'
import { KeyStore, prepareUpstream } from './backend'
import { ChatGPTAuth, ChatGPTError, OPENAI_API_BASE, OPENAI_ISSUER, type Sealed } from './chatgpt'
import { ingestFile } from './attachments'
import { OAuthConnections, defaultConnectors } from './oauth'
import { ClaudeCode } from './claude-code'
import { CliAgents, childEnv, definitionFor, systemTool } from './cli-agents'
import { createCliMissionExecutor, listCliMissionAdapterStatus } from './cli-mission-executor'
import { runConsentedCliMissionPatch, runConsentedCliMissionReview, runConsentedCliPatchAudit, type CliPatchAuditRequest, type CliPatchStartRequest } from './cli-review-consent'
import { SingleFlight } from './single-flight'
import { acpRouteDecisionDigest, acpRoutingMetadataDigest } from './acp-routing-binding'
import { createSecretStream, sanitizeExternal } from './redact'
import { isTrustedRendererUrl } from './trust'
import { sealWith, unsealWith } from './seal'
import { createAgentRuntimeHost } from './agent-runtime-host'
import { captureRuntimeConsentScope } from './runtime-consent-scope'
import { registerAgentRuntimeMissionIpc } from './agent-runtime-ipc'
import { callAgentRuntimePanelTool, isAgentRuntimePanelTool, visibleAgentRuntimePanelTools } from './agent-runtime-panel-tools'
import { createAgentRuntimeProvider, type AgentRuntimeBridgeProfile } from './agent-runtime-provider'
import { syncProviderRuntimeCatalog } from './provider-runtime-catalog-sync'
import { createProviderRuntimeMutation } from './provider-runtime-mutation'
// The embedded runtime entry is plain JavaScript and intentionally has no generated declaration file.
// @ts-expect-error cliDiscoverySummary is exported by the bundled runtime entry.
import { cliDiscoverySummary } from './agent-runtime-entry.js'
import { createProviderBridgeHost, type DesktopTargetId, type ProviderBridgeMethod } from './provider-bridge-host'
import { validateProviderBridgeArgumentLimit, runProviderBridgeResultSaveIpc, readConsentedProviderResult, publicStoredResultList, deleteConsentedProviderResult, saveConsentedProviderResult, exportConsentedProviderResult } from './provider-bridge-argument-policy'
import { validateProviderAuthorizeUrl } from './provider-oauth-url'
import { Dz23ProjectRegistry } from './dz23-project-registry'
import { initializeAuthorizedProject } from './dz23-project-initialization'
import { inspectDz23Project } from './dz23-project-inspector'
import { dz23ProjectStateDir, searchParallaxWorkspace } from './dz23-mcp'
import { localDataDir } from '../server/system'
import { startDz23McpRuntimeBridge } from './dz23-mcp-runtime-bridge'
import { createDz23McpProviderOAuth } from './dz23-mcp-provider-oauth'
import { createDz23McpDesktopTarget, type DesktopTargetAction } from './dz23-mcp-desktop-target'
import { projectStagedProposalManifest, readStagedProposalPart } from './dz23-mcp-staged-proposals'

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
const REPO_URL = 'https://github.com/LMPrado-DZ23/parallax'

// Lets tests and screenshot runs use a throwaway profile.
if (process.env.PARALLAX_USER_DATA) app.setPath('userData', process.env.PARALLAX_USER_DATA)
const dz23ProjectRegistry = new Dz23ProjectRegistry(join(app.getPath('userData'), 'dz23-projects.json'))
let dz23McpRuntimeBridge: Awaited<ReturnType<typeof startDz23McpRuntimeBridge>> | undefined
const dz23RuntimeRoot = app.isPackaged ? join(process.resourcesPath, 'dz23-runtime') : join(__dirname, '../dz23-runtime')
const runAcpProfileVerification = createAcpProfileVerifierProcess({
  scriptPath: join(dz23RuntimeRoot, 'src', 'profile-verifier-cli.js'),
  resolveNode: () => resolveDz23Node(process.env),
})
const dz23AcpProfileCatalog = new Dz23AcpProfileCatalog(join(app.getPath('userData'), 'dz23-acp-profiles.json'), async profile => {
  const result = await runAcpProfileVerification(profile)
  if (!result.cleanupConfirmed) throw Object.assign(new Error('Não foi possível confirmar a limpeza do container de verificação ACP'),
    {code:'docker_acp_profile_cleanup_unconfirmed', effects:'unknown'})
  return result.verified
})
const dz23AcpRoutingMetadata = new AcpRoutingMetadataStore(join(app.getPath('userData'), 'dz23-acp-routing-metadata.json'))
const dz23AcpMissionBindings = new Dz23AcpMissionBindings(join(app.getPath('userData'), 'dz23-acp-mission-bindings.json'))
const dz23RecoverySessions = new Map<string, Dz23MissionRuntimeSession>()
const dz23MemoryErasure = new Dz23MemoryErasureCoordinator(projectId => {
  const session = dz23RecoverySessions.get(projectId)
  if (!session) throw new Error('A sessão autorizada do projeto não está disponível')
  return session
})
const dz23AcpRecoverySessions = new Map<string, Dz23MissionRuntimeSession>()
const dz23ProviderMissions = new Map<string, { projectId: string; session: Dz23MissionRuntimeSession; gateway: LocalProviderGateway; gatewayClosed?: boolean; jobId: string }>()
const dz23ProviderMissionStarts = new SharedAbortableFlights<Awaited<ReturnType<typeof performDz23ProviderMissionRequest>>>()
const dz23AcpMissions = new Map<string, {projectId:string; session:Dz23MissionRuntimeSession; jobId:string}>()
const dz23AcpMissionStarts = new Map<string, Promise<Awaited<ReturnType<typeof performDz23AcpMission>>>>()
const originalAcpFlights = new BoundAbortableFlights<Awaited<ReturnType<typeof performDz23AcpMission>>>()
let dz23AcpProfileMutationQueue: Promise<void> = Promise.resolve()
function withDz23AcpProfileMutation<T>(operation: () => Promise<T>): Promise<T> {
  const next = dz23AcpProfileMutationQueue.then(operation)
  dz23AcpProfileMutationQueue = next.then(() => undefined, () => undefined)
  return next
}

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
const mutateProviderRuntime = createProviderRuntimeMutation({
  invalidate: () => agentRuntimeHost?.refreshProviderProfiles([]),
  refresh: async () => {
    if (!agentRuntimeHost) return
    const host = agentRuntimeHost
    await syncProviderRuntimeCatalog({
      readState: () => ensureProviderBridgeHost().call('state'),
      replace: profiles => host.refreshProviderProfiles(profiles),
    })
  },
})
const PROVIDER_CATALOG_MUTATIONS = new Set<ProviderBridgeMethod>([
  'add_provider', 'add_oauth_provider', 'update_provider', 'remove_provider',
  'import_dsh_providers', 'refresh_provider_catalog', 'oauth_refresh',
])
let agentRuntimeWorkspace: AgentRuntimeWorkspace | null = null
let agentRuntimeBusy = false
const patchValidationJobs = new Dz23PatchValidationJobs()
const cliPatchPreparations = new CliPatchPreparations()
const AGENT_RUNTIME_GRANT = 'workspace-review'
const AGENT_RUNTIME_BILLABLE_GRANT = 'owner-consented-agent-dispatch'
const AGENT_SYSTEM_INVENTORY_GRANT = 'system-budget-inventory'
const AGENT_SYSTEM_RECONCILE_OPEN_GRANT = 'system-budget-review'
const AGENT_SYSTEM_RECONCILE_DECIDE_GRANT = 'system-budget-approve'
const AGENT_MISSION_RECONCILE_OPEN_GRANT = 'mission-reconcile-review'
const AGENT_MISSION_RECONCILE_DECIDE_GRANT = 'mission-reconcile-approve'
const AGENT_MISSION_TASK_REDRIVE_GRANT = 'mission-task-redrive'
const AGENT_MEMORY_ERASE_PREVIEW_GRANT = 'memory-erasure-preview'
const AGENT_MEMORY_ERASE_CONFIRM_GRANT = 'memory-erasure-confirm'
const AGENT_SANDBOX_EXECUTE_GRANT = 'sandbox-executor'
const AGENT_SANDBOX_APPROVE_GRANT = 'sandbox-owner-approver'
const AGENT_RUNTIME_TOOLS = ['workspace_read', 'workspace_search', 'git_readonly', 'list_models', 'discover_models', 'routing_explain', 'cost_estimate', 'cli_inventory', 'cli_mission_review_start', 'cli_mission_patch_start', 'cli_mission_patch_audit_start', 'cli_mission_patch_read', 'mission_list', 'mission_status', 'mission_status_job', 'mission_pause', 'mission_cancel', 'mission_claim', 'mission_release', 'mission_staged_proposals', 'mission_staged_proposals_discard', 'memory_erase_preview', 'memory_erase_confirm', 'memory_checkpoint', 'mission_task_reconciliation_preview', 'mission_task_reconciliation_open', 'mission_task_reconciliation_decide', 'mission_task_dlq_redrive_preview', 'budget_reservations_list', 'budget_system_reservations_list', 'budget_system_reconcile', 'budget_system_reconcile_decide', 'handoff_export', 'playbook_get', 'account_status']
let providerBridgeHost: ReturnType<typeof createProviderBridgeHost> | null = null
const PROVIDER_BRIDGE_METHODS = new Set<ProviderBridgeMethod>([
  'review_synthesize',
  'results_status', 'results_set_enabled', 'results_read', 'results_export', 'results_delete', 'results_save', 'routing_status', 'routing_set', 'refresh_provider_catalog',
  'proxy_auth_status', 'proxy_auth_create', 'proxy_auth_revoke',
  'state', 'catalog', 'get_settings', 'set_setting', 'dsh_providers', 'import_dsh_providers', 'presets', 'provider_detail', 'update_provider', 'add_provider', 'add_oauth_provider', 'remove_provider', 'set_active_model', 'oauth_status', 'oauth_set_credential_mode', 'oauth_set_cli_refresh_writeback', 'oauth_refresh',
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

function isTrustedSender(event: Pick<IpcMainInvokeEvent, 'senderFrame'>): boolean {
  return isTrustedRendererUrl(event.senderFrame?.url ?? '', devServerUrl, join(__dirname, '../renderer/index.html'))
}

function handle(channel: string, fn: (event: IpcMainInvokeEvent, ...args: never[]) => unknown) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) throw new Error('Chamada IPC bloqueada de uma página não confiável')
    return fn(event, ...(args as never[]))
  })
}

/** Single main-process path for renderer and MCP ACP starts; both receive the same native consent gate. */
async function performDz23AcpMission(request: unknown, missionId: string, signal?:AbortSignal, original?:{binding:string;keyHash?:string}) {
  signal?.throwIfAborted()
  const input = request as Record<string, unknown> | null
  if (typeof input?.project_id !== 'string') throw new TypeError('A registered project is required')
  const validated = validateDz23AcpMissionStartRequest(request, missionId)
  const project = await dz23ProjectRegistry.resolve(validated.mission.project_id)
  if (original) {
    const store=new Dz23MissionIntentStore(dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),project.project_id)
    const owner=original.keyHash ? await store.getByOriginalKey(original.keyHash) : null
    if (owner && owner.mission_id!==missionId) throw new Error('Original ACP idempotency key conflict')
    const prior=await store.get(missionId)
    if (prior) {
      if (prior.idempotency_key_sha256!==missionStartIntentHash(validated.mission,original.binding) ||
          prior.original_key_sha256!==original.keyHash) throw new Error('Original ACP mission identity conflict')
      if (prior.phase!=='admitted'||!prior.job_id||!prior.job_status||prior.resume_pending) throw new Error('Original ACP start is unresolved; reconcile before retry')
      return {status:'started' as const,project_id:project.project_id,mission_id:missionId,job_id:prior.job_id,job_status:prior.job_status}
    }
  }
  const profiles = await dz23AcpProfileCatalog.list()
  const persistedBinding = await dz23AcpMissionBindings.get(project.project_id,missionId)
  let executorId = validated.profileIds?.executor
  let escalationExecutorId: string | undefined
  let reviewerId = validated.profileIds?.reviewer
  let adaptiveRoute: ReturnType<typeof selectAcpAdaptiveMissionRoutes> | undefined
  let adaptiveCandidates: AcpAdaptiveCandidateInput[] | undefined
  let routingDecisionSha256: string | undefined
  if (validated.routingMode === 'adaptive') {
    const candidateIds = new Set(validated.candidateProfileIds!)
    const metadata = await dz23AcpRoutingMetadata.list()
    const metadataById = new Map(metadata.map(item => [item.profileId,item]))
    const candidates: AcpAdaptiveCandidateInput[] = []
    for (const id of candidateIds) {
      const declaration = metadataById.get(id)
      if (!declaration || !profiles.some(profile => profile.id === id)) {
        throw new Error('Every adaptive ACP candidate must be a registered profile with saved routing declarations')
      }
      const available = profiles.some(profile => profile.id === id)
        && await dz23AcpProfileCatalog.resolve(id).then(() => true, () => false)
      candidates.push({profileId:id,declaredVendor:declaration.declaredVendor,declaredModel:declaration.declaredModel,
        ...(declaration.executableDigest ? {executableDigest:declaration.executableDigest} : {}),
        capabilities:declaration.capabilities,supportedComplexity:declaration.supportedComplexity,costSource:declaration.costSource,
        usdPerDispatch:declaration.usdPerDispatch,evidenceReference:declaration.evidenceReference.ref,
        validUntil:declaration.validUntil,available})
    }
    adaptiveCandidates = candidates
    adaptiveRoute = selectAcpAdaptiveMissionRoutes({candidates,goal:validated.mission.goal,
      acceptanceCriteria:validated.mission.acceptance_criteria,plan:validated.mission.plan})
    executorId = adaptiveRoute.executor.profileId
    escalationExecutorId = adaptiveRoute.escalation?.profileId
    reviewerId = adaptiveRoute.reviewer.profileId
    routingDecisionSha256=acpRouteDecisionDigest(candidates,adaptiveRoute)
    if (persistedBinding && (executorId!==persistedBinding.executor_profile_id || escalationExecutorId!==persistedBinding.executor_escalation_profile_id
        || reviewerId!==persistedBinding.reviewer_profile_id
        || (persistedBinding.routing_mode ?? 'manual')!=='adaptive' || persistedBinding.routing_decision_sha256!==routingDecisionSha256)) {
      throw new Error('ACP mission routing decision conflicts with its persisted idempotency binding')
    }
  } else if (persistedBinding) {
    if (validated.profileIds!.executor!==persistedBinding.executor_profile_id
        || validated.profileIds!.reviewer!==persistedBinding.reviewer_profile_id || (persistedBinding.routing_mode ?? 'manual')!=='manual') {
      throw new Error('ACP mission idempotency binding conflicts with the selected profiles')
    }
    executorId = persistedBinding.executor_profile_id
    escalationExecutorId = persistedBinding.executor_escalation_profile_id
    reviewerId = persistedBinding.reviewer_profile_id
  }
  if (!executorId || !reviewerId) throw new Error('ACP routing did not resolve two mission profiles')
  const [executorDto, reviewerDto, escalationExecutorDto] = selectDistinctAcpProfiles(
    profiles, [executorId, reviewerId, ...(escalationExecutorId ? [escalationExecutorId] : [])])
  if (!executorDto || !reviewerDto || executorDto.id === reviewerDto.id || (escalationExecutorId &&
      (!escalationExecutorDto || escalationExecutorDto.id === executorDto.id || escalationExecutorDto.id === reviewerDto.id))) {
    throw new Error('Selecione perfis ACP cadastrados e distintos para execução, escalada e auditoria')
  }
  const executeNode = validated.mission.plan.nodes.find(node => node.id === 'execute')
  // DAG attempts remain one logical task attempt. A bounded ACP fallback is a
  // separate, fingerprint-bound runtime subattempt recorded on the task state.
  if (executeNode) executeNode.max_attempts = 1
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A janela confiável não está disponível para autorizar a missão ACP')
  const consent = await dialog.showMessageBox(mainWindow, {
    type:'warning', title:'Autorizar missão ACP local', message:'A missão iniciará um executor e um revisor ACP em perfil separado.',
    detail:[
      `Projeto autorizado: ${project.name}`,
      `Pasta vinculada: ${project.path}`,
      `Objetivo: ${validated.mission.goal}`,
      `Tipo da tarefa do executor: ${String(validated.mission.plan.nodes.find(node => node.id === 'execute')?.task_type ?? 'code')}`,
      `Critérios: ${validated.mission.acceptance_criteria.join(' | ') || 'usar o objetivo como critério'}`,
      `Perfil executor: ${executorDto.id} · ${executorDto.image} · ${executorDto.executable}`,
      ...(escalationExecutorDto ? [`Fallback de execução (uma tentativa apenas): ${escalationExecutorDto.id} · ${escalationExecutorDto.image} · ${escalationExecutorDto.executable}. Só será usado após falha comprovada antes de iniciar o agente; nunca após resultado incerto ou cancelamento.`] : []),
      `Perfil revisor: ${reviewerDto.id} · ${reviewerDto.image} · ${reviewerDto.executable}`,
      ...(adaptiveRoute ? [
        `Roteamento ACP adaptativo: executor nível ${adaptiveRoute.executor.complexity} (score ${adaptiveRoute.executor.score}); auditor nível ${adaptiveRoute.reviewer.complexity} (score ${adaptiveRoute.reviewer.score}).`,
        `Custo declarado máximo da missão: USD ${adaptiveRoute.declaredMaximumMissionCostUsd}; executor USD ${adaptiveRoute.executor.costUsdPerDispatch} (${adaptiveRoute.executor.costSource}; ${adaptiveRoute.executor.evidenceReference}); ${adaptiveRoute.escalation ? `fallback USD ${adaptiveRoute.escalation.costUsdPerDispatch} (${adaptiveRoute.escalation.costSource}; ${adaptiveRoute.escalation.evidenceReference}); ` : ''}auditor USD ${adaptiveRoute.reviewer.costUsdPerDispatch} (${adaptiveRoute.reviewer.costSource}; ${adaptiveRoute.reviewer.evidenceReference}).`,
        `Identidades/modelos declarados: executor ${adaptiveRoute.executor.identity.vendor}/${adaptiveRoute.executor.identity.model}; auditor ${adaptiveRoute.reviewer.identity.vendor}/${adaptiveRoute.reviewer.identity.model}. Diversidade de modelo: ${adaptiveRoute.reviewerIndependence}.`,
        `Candidatos inelegíveis para execução: ${adaptiveRoute.executor.exclusions.map(item=>`${item.profileId ?? 'perfil desconhecido'}: ${item.reasons.join(',')}`).join('; ') || 'nenhum'}.`,
        `Candidatos inelegíveis para auditoria: ${adaptiveRoute.reviewer.exclusions.map(item=>`${item.profileId ?? 'perfil desconhecido'}: ${item.reasons.join(',')}`).join('; ') || 'nenhum'}.`,
      ] : []),
      'Os perfis ACP são distintos, mas a identidade real de modelo/provedor do revisor não foi verificada; independência entre modelos não está comprovada.',
      ...(adaptiveRoute ? ['O roteamento usa capacidades, níveis, custo e identidade declarados por você. O Parallax verificou disponibilidade e isolamento local, mas não consegue comprovar o modelo carregado pelo agente nem o custo indicado pela referência.'] : []),
      'O Parallax revalidará as imagens e tentará limpar os containers de preflight antes de iniciar a missão.',
      'Durante a missão, os containers ACP não terão rede nem receberão credenciais API/OAuth. Tarefas que dependam de serviços remotos não funcionarão neste modo offline.',
      'O executor recebe leitura brokerizada e pode propor alterações apenas em staging em memória. O revisor é somente leitura. Nenhuma alteração é aplicada ou commitada automaticamente.',
      'Digest confere identidade do conteúdo da imagem, não autentica seu publicador. Só autorize imagens cuja origem você verificou.',
    ].join('\n'),
    buttons:['Cancelar','Autorizar e iniciar'],defaultId:0,cancelId:0,noLink:true,
  } satisfies MessageBoxOptions)
  if (consent.response !== 1) return {status:'cancelled' as const}
  signal?.throwIfAborted()
  let session!: Dz23MissionRuntimeSession
  let createdBinding=false
  let consentedMetadataDigest:string|undefined
  await withDz23AcpProfileMutation(async () => {
    if (adaptiveRoute && adaptiveCandidates) {
      const latest = await dz23AcpRoutingMetadata.list()
      const selectedIds=[adaptiveRoute.executor.profileId,adaptiveRoute.reviewer.profileId,...(adaptiveRoute.escalation?[adaptiveRoute.escalation.profileId]:[])]
      const originalDigest=adaptiveCandidates.filter(c=>selectedIds.includes(c.profileId)).map(c=>({profileId:c.profileId,declaredVendor:c.declaredVendor,declaredModel:c.declaredModel,
        executableDigest:c.executableDigest,capabilities:c.capabilities,supportedComplexity:c.supportedComplexity,costSource:c.costSource,
        usdPerDispatch:c.usdPerDispatch,evidenceReference:{ref:c.evidenceReference,costSource:c.costSource,usdPerDispatch:c.usdPerDispatch},validUntil:c.validUntil}))
      consentedMetadataDigest=acpRoutingMetadataDigest(selectedIds,originalDigest)
      if(acpRoutingMetadataDigest(selectedIds,latest)!==consentedMetadataDigest) {
        throw new Error('ACP routing declarations changed after consent was presented; review the route again')
      }
      const latestById = new Map(latest.map(item => [item.profileId,item]))
      const latestCandidates: AcpAdaptiveCandidateInput[] = []
      for (const prior of adaptiveCandidates) {
        const current = latestById.get(prior.profileId)
        if (!current) throw new Error('ACP adaptive routing metadata changed before dispatch; review the route again')
        const available = profiles.some(profile => profile.id === current.profileId)
          && await dz23AcpProfileCatalog.resolve(current.profileId).then(() => true, () => false)
        latestCandidates.push({profileId:current.profileId,declaredVendor:current.declaredVendor,declaredModel:current.declaredModel,
          ...(current.executableDigest ? {executableDigest:current.executableDigest} : {}),capabilities:current.capabilities,
          supportedComplexity:current.supportedComplexity,costSource:current.costSource,usdPerDispatch:current.usdPerDispatch,
          evidenceReference:current.evidenceReference.ref,validUntil:current.validUntil,available})
      }
      const rechecked = selectAcpAdaptiveMissionRoutes({candidates:latestCandidates,goal:validated.mission.goal,
        acceptanceCriteria:validated.mission.acceptance_criteria,plan:validated.mission.plan})
      if (acpRouteDecisionDigest(latestCandidates,rechecked)!==routingDecisionSha256) {
        throw new Error('ACP adaptive route changed after consent was presented; no mission was started')
      }
    }
    const [executorProfile, reviewerProfile] = await Promise.all([
      dz23AcpProfileCatalog.resolve(executorId!), dz23AcpProfileCatalog.resolve(reviewerId!),
    ])
    const escalationProfile = escalationExecutorId ? await dz23AcpProfileCatalog.resolve(escalationExecutorId) : undefined
    const routingMetadataSha256=validated.routingMode==='adaptive' ? consentedMetadataDigest : undefined
    if(validated.routingMode==='adaptive'&&(!routingMetadataSha256||routingMetadataSha256!==acpRoutingMetadataDigest(
      [executorProfile.id,reviewerProfile.id,...(escalationProfile?[escalationProfile.id]:[])],await dz23AcpRoutingMetadata.list()))) {
      throw new Error('ACP routing metadata changed before binding; review the route again')
    }
    const existing = await dz23AcpMissionBindings.get(project.project_id,missionId)
    if (existing && (existing.executor_profile_id!==executorProfile.id || existing.executor_escalation_profile_id!==escalationProfile?.id
        || existing.reviewer_profile_id!==reviewerProfile.id
        || (existing.routing_mode ?? 'manual')!==validated.routingMode || existing.routing_decision_sha256!==routingDecisionSha256
        || existing.routing_metadata_sha256!==routingMetadataSha256)) {
      throw new Error('ACP mission idempotency binding conflicts with the selected profiles')
    }
    if (!existing) {
      await dz23AcpMissionBindings.add({project_id:project.project_id,mission_id:missionId,
        executor_profile_id:executorProfile.id,...(escalationProfile ? {executor_escalation_profile_id:escalationProfile.id} : {}),
        reviewer_profile_id:reviewerProfile.id,routing_mode:validated.routingMode,
        ...(routingMetadataSha256 ? {routing_metadata_sha256:routingMetadataSha256} : {}),
        ...(routingDecisionSha256 ? {routing_decision_sha256:routingDecisionSha256} : {})})
      createdBinding=true
    }
    try {
      session = new Dz23MissionRuntimeSession({projectId:project.project_id,
        stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
        runtimeRoot:dz23RuntimeRoot,workspaceRoots:[project.path],
        acpMission:{projectId:project.project_id,profiles:[executorProfile,...(escalationProfile ? [escalationProfile] : []),reviewerProfile],
          taskProfiles:{execute:escalationProfile ? [executorProfile.id,escalationProfile.id] : executorProfile.id,review:reviewerProfile.id},
          ...(routingDecisionSha256 ? {routeDecisionSha256:routingDecisionSha256} : {})}})
    } catch (error) {
      await dz23AcpMissionBindings.remove(project.project_id, missionId)
      throw error
    }
  })
  if (signal?.aborted) {
    const closed=await session.close().catch(()=>({cleanupConfirmed:false,unresolvedMissionIds:[missionId]}))
    if (closed.cleanupConfirmed) {
      if (createdBinding) await dz23AcpMissionBindings.remove(project.project_id,missionId)
    } else dz23AcpMissions.set(missionId,{projectId:project.project_id,session,jobId:''})
    signal.throwIfAborted()
  }
  try {
    signal?.throwIfAborted()
    const started = await session.startMission(validated.mission, () => true,original?.binding,original?.keyHash)
    dz23AcpMissions.set(missionId,{projectId:project.project_id,session,jobId:started.job_id})
    return {status:'started' as const,project_id:started.project_id,mission_id:started.mission_id,job_id:started.job_id,job_status:started.status}
  } catch (error) {
    const pending = await session.pendingStarts().catch(() => [])
    if (pending.some(item => item.mission_id === missionId)) dz23AcpMissions.set(missionId,{projectId:project.project_id,session,jobId:''})
    else {
      const closed = await session.close().catch(() => ({cleanupConfirmed:false,unresolvedMissionIds:[missionId]}))
      if (closed.cleanupConfirmed) await dz23AcpMissionBindings.remove(project.project_id, missionId)
      else dz23AcpMissions.set(missionId,{projectId:project.project_id,session,jobId:''})
    }
    throw error
  }
}

async function startDz23AcpMission(request: unknown, requestId?: string, signal?:AbortSignal) {
  signal?.throwIfAborted()
  if (!requestId) return performDz23AcpMission(request,randomUUID(),signal)
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)) {
    throw new TypeError('MCP ACP mission requires a valid request_id UUID')
  }
  const input=request as Record<string,unknown> | null
  if (!input || typeof input!=='object' || Array.isArray(input) || input.request_id!==requestId) throw new TypeError('Invalid MCP ACP mission request')
  const normalizedInput={...input}
  delete normalizedInput.request_id
  const missionId=deriveDz23McpAcpMissionId(requestId,normalizedInput)
  const projectId=normalizedInput.project_id as string
  const inFlight=dz23AcpMissionStarts.get(missionId)
  if (inFlight) return inFlight
  const active=dz23AcpMissions.get(missionId)
  if (active) {
    if (active.projectId!==projectId || !active.jobId) throw new Error('The prior ACP start is unresolved; reconcile it before retrying')
    const state=await active.session.status(active.jobId)
    return {status:'started' as const,project_id:active.projectId,mission_id:missionId,job_id:active.jobId,
      job_status:typeof state.status==='string'?state.status:'unknown'}
  }
  const operation=performDz23AcpMission(normalizedInput,missionId,signal).finally(()=>dz23AcpMissionStarts.delete(missionId))
  dz23AcpMissionStarts.set(missionId,operation)
  return operation
}

async function performNativeSwarmStart(validated:ValidatedNativeSwarm, missionId:string, signal:AbortSignal, binding:string, originalKeyHash?:string) {
  signal.throwIfAborted()
  const project=await dz23ProjectRegistry.resolve(validated.mission.project_id)
  if (project.project_id!==validated.mission.project_id || missionId!==validated.mission.mission_id || !mainWindow || mainWindow.isDestroyed()) {
    throw new Error('A registered project and trusted Parallax window are required')
  }
  const parent=mainWindow
  const disclosure=nativeSwarmConsent(validated)
  const choice=await dialog.showMessageBox(parent,{type:'warning',title:'Autorizar swarm API/OAuth',...disclosure,
    buttons:['Cancelar','Autorizar e iniciar'],defaultId:0,cancelId:0,noLink:true})
  signal.throwIfAborted()
  if (parent.isDestroyed() || mainWindow!==parent) throw new Error('Trusted Parallax window changed during consent')
  if (choice.response!==1) return {status:'cancelled' as const}
  if (dz23ProviderMissions.has(missionId)) throw new Error('Provider mission identifier collision')
  const gateway=await startProviderGatewayForMissionTargets({keys,chatgpt,oauth,targets:validated.targets,
    projectId:project.project_id,missionId,maxCalls:validated.maxCalls})
  let session:Dz23MissionRuntimeSession | undefined
  try {
    session=new Dz23MissionRuntimeSession({projectId:project.project_id,
      stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
      runtimeRoot:dz23RuntimeRoot,workspaceRoots:[project.path],providerGateway:gateway,
      missionBudget:validated.budget,missionMaxCalls:validated.maxCalls,allowNativeSwarm:true})
    signal.throwIfAborted()
    const started=await session.startMission(validated.mission,()=>true,binding,originalKeyHash)
    dz23ProviderMissions.set(missionId,{projectId:project.project_id,session,gateway,jobId:started.job_id})
    return {status:'started' as const,project_id:started.project_id,mission_id:started.mission_id,job_id:started.job_id,job_status:started.status}
  } catch (error) {
    const pending=await session?.pendingStarts().catch(()=>[]) ?? []
    if (session && pending.some(item=>item.mission_id===missionId)) {
      dz23ProviderMissions.set(missionId,{projectId:project.project_id,session,gateway,jobId:''})
    } else {
      const closed=await session?.close().catch(()=>({cleanupConfirmed:false}))
      if (!session || closed?.cleanupConfirmed) await gateway.close().catch(()=>undefined)
    }
    throw error
  }
}

async function performDz23ProviderMissionRequest(request: unknown, missionId: string, signal?: AbortSignal, trustedSender?: WebContents, binding?: string, originalKeyHash?:string) {
  signal?.throwIfAborted()
  const input=request as Record<string,unknown> | null
  if (!input || typeof input!=='object' || Array.isArray(input)) throw new TypeError('Invalid provider mission request')
  const project=await dz23ProjectRegistry.resolve(input.project_id as string)
  const trustedRequest={...input,project_id:project.project_id,mission_id:missionId}
  const result=await runDz23ProviderMissionAfterConsent(trustedRequest,async disclosure=>{
    signal?.throwIfAborted()
    if (!mainWindow || mainWindow.isDestroyed() || (trustedSender && trustedSender!==mainWindow.webContents)) throw new Error('A trusted Parallax window is required to authorize this mission')
    const choice=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Autorizar missão API/OAuth',message:disclosure.message,
      detail:disclosure.detail + (binding ? `

Original mission_id: ${missionId}
Política explícita do chamador.
Destinos por tarefa: ${(request as {plan:{nodes:Array<{id:string;target:string}>}}).plan.nodes.map(n=>`${n.id} → ${n.target}`).join('\n')}
Identidade da política e solicitação: ${binding}` : ''),buttons:['Cancelar','Autorizar e iniciar'],defaultId:0,cancelId:0,noLink:true} satisfies MessageBoxOptions)
    signal?.throwIfAborted()
    if (!mainWindow || mainWindow.isDestroyed() || (trustedSender && trustedSender!==mainWindow.webContents)) throw new Error('The trusted Parallax window closed before mission consent completed')
    return choice.response===1
  },async validated=>{
    signal?.throwIfAborted()
    if (!mainWindow || mainWindow.isDestroyed() || (trustedSender && trustedSender!==mainWindow.webContents)) throw new Error('A trusted Parallax window is required before starting this mission')
    if (dz23ProviderMissions.has(missionId)) throw new Error('Provider mission identifier collision')
    const gateway=await startProviderGatewayForMissionTargets({keys,chatgpt,oauth,targets:validated.targets,
      projectId:project.project_id,missionId,maxCalls:validated.maxCalls})
    let session:Dz23MissionRuntimeSession
    try {
      session=new Dz23MissionRuntimeSession({projectId:project.project_id,
        stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
        runtimeRoot:dz23RuntimeRoot,workspaceRoots:[project.path],providerGateway:gateway,missionBudget:validated.budget,missionMaxCalls:validated.maxCalls})
    } catch(error) { await gateway.close().catch(()=>undefined); throw error }
    try {
      signal?.throwIfAborted()
      const started=await session.startMission(validated.mission,()=>true,binding,originalKeyHash)
      dz23ProviderMissions.set(missionId,{projectId:project.project_id,session,gateway,jobId:started.job_id})
      return {project_id:started.project_id,mission_id:started.mission_id,job_id:started.job_id,job_status:started.status}
    } catch(error) {
      const pending=await session.pendingStarts().catch(()=>[])
      if (pending.some(item=>item.mission_id===missionId)) dz23ProviderMissions.set(missionId,{projectId:project.project_id,session,gateway,jobId:''})
      else {
        const closed=await session.close().catch(()=>({cleanupConfirmed:false,unresolvedMissionIds:[missionId]}))
        if (closed.cleanupConfirmed) await gateway.close().catch(()=>undefined)
      }
      throw error
    }
  })
  return result.status==='cancelled'?{status:'cancelled' as const}:{status:'started' as const,...result.result}
}

async function startDz23ProviderMissionFromMcp(request: unknown, requestId: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)) {
    throw new TypeError('MCP provider mission requires a valid request_id UUID')
  }
  if (!request || typeof request!=='object' || Array.isArray(request)) throw new TypeError('Invalid MCP provider mission request')
  const input=request as Record<string,unknown>
  const missionId=deriveDz23McpProviderMissionId(requestId,input)
  const projectId=input.project_id as string
  const active=dz23ProviderMissions.get(missionId)
  if (active) {
    if (active.projectId!==projectId || !active.jobId) throw new Error('The prior provider mission start is unresolved; reconcile it before retrying')
    const state=await active.session.status(active.jobId)
    return {status:'started' as const,project_id:active.projectId,mission_id:missionId,job_id:active.jobId,
      job_status:typeof state.status==='string'?state.status:'unknown'}
  }
  return dz23ProviderMissionStarts.run(missionId,flightSignal=>performDz23ProviderMissionRequest(input,missionId,flightSignal),signal)
}

const originalMissionStart = createOriginalMissionStart({
  resolveState:async projectId => {
    const project=await dz23ProjectRegistry.resolve(projectId)
    return {projectId:project.project_id,stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id)}
  },
  start:(request,missionId,signal,binding,keyHash)=>performDz23ProviderMissionRequest(request,missionId,signal,undefined,binding,keyHash),
  startSwarm:performNativeSwarmStart,
  resume:async(projectId,missionId,jobId,signal,recovery)=>{
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required to resume this mission')
    if (!dz23ProviderMissions.has(missionId)) {
      const project=await dz23ProjectRegistry.resolve(projectId)
      const validated=validateDz23ProviderMissionStart(recovery.request)
      if (validated.mission.project_id!==project.project_id || validated.mission.mission_id!==missionId) throw new Error('Recovery scope changed')
      const parent=mainWindow
      const choice=await dialog.showMessageBox(parent,{type:'warning',title:'Autorizar recuperação de missão',
        message:'Recuperar a missão pausada após reiniciar o runtime?',
        detail:`Projeto: ${project.name}\nMissão: ${missionId}\nJob persistido: ${jobId}\nA recuperação pode gerar cobranças dos provedores. Limite diário: US$ ${validated.budget.dailyLimitUsd}. Máximo de chamadas: ${validated.maxCalls}.\nDestinos autorizados: ${validated.targets.map(t=>`${t.providerId}:${t.model} (${t.authSource})`).join(', ')}\nIdentidade da política: ${recovery.binding}`,
        buttons:['Cancelar','Autorizar recuperação'],defaultId:0,cancelId:0,noLink:true})
      if (choice.response!==1) return {status:'cancelled' as const}
      signal.throwIfAborted()
      if (parent.isDestroyed() || mainWindow!==parent || dz23ProviderMissions.has(missionId)) throw new Error('Recovery session changed during authorization')
      const gateway=await startProviderGatewayForMissionTargets({keys,chatgpt,oauth,targets:validated.targets,
        projectId:project.project_id,missionId,maxCalls:validated.maxCalls})
      let session:Dz23MissionRuntimeSession | undefined
      try {
        session=new Dz23MissionRuntimeSession({projectId:project.project_id,
          stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
          runtimeRoot:dz23RuntimeRoot,workspaceRoots:[project.path],providerGateway:gateway,missionBudget:validated.budget,missionMaxCalls:validated.maxCalls})
        signal.throwIfAborted()
        const resumed=await session.resumePersisted(jobId,validated.mission,recovery.binding,validated.maxCalls)
        dz23ProviderMissions.set(missionId,{projectId:project.project_id,session,gateway,jobId:resumed.job_id})
        return {status:'resumed' as const,project_id:resumed.project_id,mission_id:resumed.mission_id,job_id:resumed.job_id,job_status:resumed.status}
      } catch (error) {
        if (session) await session.close().catch(()=>undefined)
        await gateway.close().catch(()=>undefined)
        throw error
      }
    }
    return resumeDz23Mission(projectId,missionId,mainWindow,signal,jobId)
  },
})

async function startOriginalMissionFromMcp(input: unknown, policy: unknown, signal?: AbortSignal) {
  if (policy && typeof policy==='object' && 'kind' in policy && (policy.kind==='cli_review' || policy.kind==='cli_patch')) {
    signal?.throwIfAborted()
    const selectedPolicy=originalCliPolicySchema.parse(policy)
    const host=agentRuntimeHost
    const workspace=agentRuntimeWorkspace
    if (!host || !workspace || agentRuntimeBusy || !mainWindow || mainWindow.isDestroyed() || !host.hasCliExecutorInjection()) {
      throw new Error('A selected workspace and trusted desktop CLI executor are required')
    }
    agentRuntimeBusy=true
    try {
      const current=()=>!signal?.aborted && agentRuntimeHost===host && agentRuntimeWorkspace===workspace && !!mainWindow && !mainWindow.isDestroyed()
      if (!current()) throw new Error('The CLI workspace or authorization context changed')
      const patch=selectedPolicy.kind==='cli_patch'
      const options={host,cliAgents,workspace,grantId:AGENT_RUNTIME_GRANT,signal,isWorkspaceCurrent:current,
        resolveProject:(id:string)=>dz23ProjectRegistry.resolve(id),
        confirm:async (disclosure:Parameters<Parameters<typeof runConsentedCliMissionReview>[0]['confirm']>[0])=>{
          signal?.throwIfAborted()
          if (!current()) throw new Error('A trusted desktop window is required for CLI consent')
          const choice=await dialog.showMessageBox(mainWindow!,{type:'warning',title:patch?'Autorizar proposta de patch por CLI':'Autorizar revisão por CLI',
            message:`Enviar esta tarefa para ${disclosure.cliName}?`,
            detail:`Projeto: ${disclosure.projectName}\nMissão: ${disclosure.missionId}\nCLI: ${disclosure.cliId} ${disclosure.version??''}\nTexto: ${disclosure.promptChars} caracteres\nSHA-256: ${disclosure.promptSha256}\n\nA CLI usa a sessão local e pode consumir cota ou gerar cobrança. O processo mantém as permissões do usuário do sistema. ${patch?'O resultado é uma proposta textual de diff, sem aplicação automática.':'A revisão recebe apenas o texto fornecido.'}`,
            buttons:['Cancelar','Enviar uma vez'],defaultId:0,cancelId:0,noLink:true})
          signal?.throwIfAborted()
          return choice.response===1 && current()
        }}
      return await runRegisteredOriginalCliMission(input,selectedPolicy,options)
    } finally { agentRuntimeBusy=false }
  }
  if (policy && typeof policy==='object' && 'kind' in policy && (policy.kind==='acp'||policy.kind==='acp_adaptive')) {
    signal?.throwIfAborted()
    const selected=originalMissionDispatchPolicySchema.parse(policy)
    if (!('kind' in selected) || (selected.kind!=='acp' && selected.kind!=='acp_adaptive')) throw new Error('Invalid ACP policy')
    const projectId=(input as {project_id?:unknown} | null)?.project_id
    if (typeof projectId!=='string') throw new TypeError('Registered project ID required')
    return runOriginalAcpMission(input,{projectId,...(selected.kind==='acp'
      ? {executorProfileId:selected.executorProfileId,reviewerProfileId:selected.reviewerProfileId}
      : {candidateProfileIds:selected.candidateProfileIds})},async (request,missionId,originalKey)=>{
      signal?.throwIfAborted()
      const binding=createHash('sha256').update(stableJson([input,selected])).digest('hex')
      const keyHash=originalKey ? createHash('sha256').update(originalKey).digest('hex') : undefined
      const flightKey=stableJson([projectId,missionId])
      return originalAcpFlights.run(flightKey,binding,async flightSignal=>{
        if (dz23AcpMissionStarts.has(missionId)) throw new Error('ACP mission start already in progress')
        return performDz23AcpMission(request,missionId,flightSignal,{binding,keyHash})
      },signal)
    })
  }
  return originalMissionStart(input,policy,signal)
}

async function resolveSelectedParallaxProject() {
  const selected=agentRuntimeWorkspace
  if (!selected) return undefined
  for (const candidate of await dz23ProjectRegistry.list()) {
    if (!candidate.available) continue
    const project=await dz23ProjectRegistry.resolve(candidate.project_id)
    if (runtimeProjectId(project.path)===selected.projectId) return project
  }
  return undefined
}

async function resolveSelectedDz23MissionJob(jobId: string) {
  if (!jobId || jobId.length>128) return undefined
  const project=await resolveSelectedParallaxProject()
  if (!project) return undefined
  const owner=findSelectedMissionJobOwner(jobId,project.project_id,dz23ProviderMissions,dz23AcpMissions)
  return owner?{project,missionId:owner.missionId,kind:owner.kind}:undefined
}

async function cancelDz23Mission(projectId: string, missionId: string): Promise<Record<string,unknown>> {
  const project = await dz23ProjectRegistry.resolve(projectId)
  const active = dz23ProviderMissions.get(missionId)
  let activeAcp = dz23AcpMissions.get(missionId)
  if (!active && (!activeAcp || activeAcp.projectId !== project.project_id)) {
    const binding = await dz23AcpMissionBindings.get(project.project_id, missionId)
    if (binding) {
      const session = await getDz23AcpRecoverySession(project.project_id, project.path, missionId)
      const recovered = await session.attachRecoveredMissionJob(missionId)
      activeAcp = {projectId:project.project_id,session,jobId:recovered.job_id}
      dz23AcpMissions.set(missionId,activeAcp)
    }
  }
  const activeSession = active?.projectId === project.project_id ? active : activeAcp?.projectId === project.project_id ? activeAcp : undefined
  if (!activeSession || !activeSession.jobId) throw new Error('Esta sessão não possui um job ativo cancelável; reconcilie o início antes de tentar novamente')
  const result = await activeSession.session.cancel(activeSession.jobId)
  if (['completed','awaiting_acceptance','failed','failed_safe','cancelled','deadline_exceeded','superseded'].includes(String(result.status))) {
    const closed = await activeSession.session.close()
    if (closed.cleanupConfirmed) {
      if (active?.projectId === project.project_id) { await active.gateway.close(); dz23ProviderMissions.delete(missionId) }
      if (activeAcp?.projectId === project.project_id) {
        dz23AcpMissions.delete(missionId)
        await dz23AcpMissionBindings.remove(project.project_id,missionId)
        dz23AcpRecoverySessions.delete(`${project.project_id}\0${missionId}`); acpRecoveryRoots.delete(`${project.project_id}\0${missionId}`)
      }
    }
  }
  return {...result,project_id:project.project_id,mission_id:missionId,job_id:activeSession.jobId}
}

async function pauseDz23Mission(projectId: string, missionId: string): Promise<Record<string,unknown>> {
  const project = await dz23ProjectRegistry.resolve(projectId)
  const provider = dz23ProviderMissions.get(missionId)
  const acp = dz23AcpMissions.get(missionId)
  const active = provider?.projectId === project.project_id ? provider : acp?.projectId === project.project_id ? acp : undefined
  if (!active?.jobId) throw new Error('A pausa só está disponível para uma missão ainda controlada pela sessão Parallax ativa')
  const result = await active.session.pause(active.jobId)
  return {...result,project_id:project.project_id,mission_id:missionId}
}

const missionResumeFlights = new BoundAbortableFlights<Awaited<ReturnType<typeof performResumeDz23Mission>>>()

function resumeDz23Mission(projectId:string,missionId:string,window:BrowserWindow|null,signal?:AbortSignal,expectedProviderJobId?:string) {
  const key=stableJson([projectId,missionId])
  const binding=stableJson([expectedProviderJobId ?? null])
  return missionResumeFlights.run(key,binding,flightSignal=>
    performResumeDz23Mission(projectId,missionId,window,flightSignal,expectedProviderJobId),signal)
}

async function performResumeDz23Mission(projectId: string, missionId: string, window: BrowserWindow | null, signal?:AbortSignal, expectedProviderJobId?:string) {
  signal?.throwIfAborted()
  const project = await dz23ProjectRegistry.resolve(projectId)
  const provider = dz23ProviderMissions.get(missionId)
  let acp = dz23AcpMissions.get(missionId)
  if (!provider && (!acp || acp.projectId !== project.project_id)) {
    const binding = await dz23AcpMissionBindings.get(project.project_id,missionId)
    if (binding) {
      const store=new Dz23MissionIntentStore(dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),project.project_id)
      const intent=await store.get(missionId)
      if (!intent?.job_id) throw new Error('Persisted ACP resume receipt is missing')
      assertResumableMissionIntent(intent,intent.job_id)
      const session = await getDz23AcpRecoverySession(project.project_id,project.path,missionId)
      const recovered = await session.attachRecoveredMissionJob(missionId,intent.job_id)
      if (recovered.status !== 'paused') throw new Error('Only an exactly identified persisted paused ACP job can be resumed')
      acp = {projectId:project.project_id,session,jobId:recovered.job_id}
      dz23AcpMissions.set(missionId,acp)
    }
  }
  const active = provider?.projectId === project.project_id ? provider : acp?.projectId === project.project_id ? acp : undefined
  if (!active?.jobId) throw new Error('A retomada só está disponível para uma missão ainda controlada pela sessão Parallax ativa')
  const jobId = active.jobId
  if (expectedProviderJobId && (active !== provider || jobId !== expectedProviderJobId)) throw new Error('O job de provedor não corresponde ao recibo persistido')
  const before = await active.session.status(jobId)
  if (before.status !== 'paused' || before.project_id !== project.project_id || before.mission_id !== missionId) {
    throw new Error('A missão não está pausada ou seu estado não pôde ser confirmado')
  }
  const isProvider = provider?.projectId === project.project_id
  const consentOptions:MessageBoxOptions = {
    type:'warning',title:'Retomar missão',message:'Retomar pode iniciar novas chamadas de agentes.',
    detail:isProvider
      ? `Projeto: ${project.name}\nMissão: ${missionId}\nJob pausado: ${jobId}\nA execução pode gerar cobranças do provedor. Os limites e reservas configurados para a missão continuam aplicáveis, mas a cobrança real pode diferir da estimativa.`
      : `Projeto: ${project.name}\nMissão: ${missionId}\nJob pausado: ${jobId}\nA missão ACP local continuará em staging. Nenhuma alteração é aplicada automaticamente à pasta do projeto.`,
    buttons:['Manter pausada','Retomar missão'],defaultId:0,cancelId:0,noLink:true,
  }
  const consent = window ? await dialog.showMessageBox(window,consentOptions) : await dialog.showMessageBox(consentOptions)
  if (consent.response !== 1) return {status:'cancelled' as const}
  signal?.throwIfAborted()
  if ((window && window.isDestroyed()) || active.jobId !== jobId) throw new Error('A sessão de retomada mudou durante a autorização')
  // Desktop and MCP resumes must advance the same durable receipt.
  const store = !isProvider || !expectedProviderJobId
    ? new Dz23MissionIntentStore(dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),project.project_id)
    : undefined
  const intent = store ? await store.get(missionId) : null
  if (store) assertResumableMissionIntent(intent,jobId)
  if (store && intent) await store.beginResume(missionId,intent.idempotency_key_sha256,jobId)
  const resumed = await active.session.resume(jobId)
  active.jobId = resumed.job_id
  if (store && intent) await store.finishResume(missionId,intent.idempotency_key_sha256,jobId,
    {job_id:resumed.job_id,job_status:resumed.status})
  return {status:'resumed' as const,project_id:resumed.project_id,mission_id:resumed.mission_id,job_id:resumed.job_id,job_status:resumed.status}
}

function registerIpc() {
  handle('dz23:projects:list', async () => dz23ProjectRegistry.list())
  handle('dz23:projects:pick', async (event): Promise<Dz23Project | null> => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: 'Selecionar projeto para as missões',
      buttonLabel: 'Autorizar pasta',
      properties: ['openDirectory'],
    }
    const choice = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (choice.canceled || !choice.filePaths[0]) return null
    return dz23ProjectRegistry.register(choice.filePaths[0])
  })
  handle('dz23:projects:inspect', async (_event, projectId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    return inspectDz23Project(project)
  })
  handle('dz23:projects:search', async (_event, projectId: string, query: string, regex?: boolean, maxResults?: number): Promise<Dz23WorkspaceSearchResult> => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    return searchParallaxWorkspace({
      projectId: project.project_id,
      workspaceRoot: project.path,
      query,
      regex,
      maxResults,
      stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), project.project_id),
      runtimeRoot: dz23RuntimeRoot,
    })
  })

  handle('dz23:acp-profiles:list', async () => dz23AcpProfileCatalog.list())
  handle('dz23:acp-routing-metadata:list', async () => dz23AcpRoutingMetadata.list())
  handle('dz23:acp-routing-metadata:set', async (event, input: unknown) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid ACP routing metadata')
    const metadata = validateAcpRoutingMetadataInput(input)
    const profile = (await dz23AcpProfileCatalog.list()).find(item => item.id === metadata.profileId)
    if (!profile) throw new Error('Cadastre e verifique o perfil ACP antes de configurar o roteamento')
    const window = BrowserWindow.fromWebContents(event.sender)
    const consentOptions:MessageBoxOptions = {
      type:'warning',title:'Autorizar metadados de roteamento ACP',
      message:'Estas declarações serão armazenadas para uso futuro no roteamento ACP. A seleção automática ainda não está conectada. O Parallax não confirma o modelo nem a cobrança real.',
      detail:[
        'Perfil verificado: ' + profile.id,
        'Fornecedor declarado: ' + metadata.declaredVendor,
        'Modelo declarado: ' + metadata.declaredModel,
        'Capacidades declaradas: ' + (metadata.capabilities.join(', ') || 'nenhuma'),
        'Níveis de complexidade declarados: ' + metadata.supportedComplexity.join(', '),
        'Custo declarado por despacho: USD ' + String(metadata.usdPerDispatch) + ' (' + metadata.costSource + ')',
        'Referência de evidência declarada: ' + metadata.evidenceReference.ref,
        'Válido até: ' + metadata.validUntil,
        'O Parallax valida a consistência e a expiração destes campos, mas não verifica se a referência comprova o custo nem se fornecedor/modelo correspondem ao que o CLI realmente executa.',
        'Uma missão ACP ainda exigirá consentimento separado e manterá o executor em staging e o revisor somente leitura.',
      ].join('\n'),
      buttons:['Cancelar','Salvar declarações'],defaultId:0,cancelId:0,noLink:true,
    }
    const consent = window ? await dialog.showMessageBox(window,consentOptions) : await dialog.showMessageBox(consentOptions)
    if (consent.response !== 1) return {cancelled:true as const}
    return withDz23AcpProfileMutation(() => dz23AcpRoutingMetadata.set(metadata, async () => true))
  })
  handle('dz23:acp-routing-metadata:remove', async (event, profileId: string) => {
    if (typeof profileId !== 'string' || !/^parallax-acp-[a-f0-9]{32}$/.test(profileId)) throw new TypeError('Invalid ACP profile ID')
    const metadata = await dz23AcpRoutingMetadata.get(profileId)
    if (!metadata) return false
    const window = BrowserWindow.fromWebContents(event.sender)
    const consentOptions:MessageBoxOptions = {
      type:'warning',title:'Remover declarações de roteamento ACP',
      message:'O perfil deixará de ser elegível para seleção ACP automática.',
      detail:'Perfil: ' + profileId + '\nFornecedor/modelo declarados: ' + metadata.declaredVendor + ' / ' + metadata.declaredModel,
      buttons:['Manter declarações','Remover'],defaultId:0,cancelId:0,noLink:true,
    }
    const consent = window ? await dialog.showMessageBox(window,consentOptions) : await dialog.showMessageBox(consentOptions)
    return consent.response === 1 ? withDz23AcpProfileMutation(() => dz23AcpRoutingMetadata.remove(profileId, async () => true)) : false
  })
  handle('dz23:acp-profiles:import', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: 'Importar manifesto local de perfil ACP',
      buttonLabel: 'Revisar manifesto',
      properties: ['openFile'],
      filters: [{name:'Perfil ACP JSON',extensions:['json']}],
    }
    const choice = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    if (choice.canceled || choice.filePaths.length !== 1) return {cancelled:true as const}
    const filePath = choice.filePaths[0]
    const manifestHandle = await open(filePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0))
    let manifestBytes: Buffer
    try {
      const fileStat = await manifestHandle.stat()
      if (!fileStat.isFile() || fileStat.size > 256 * 1024) throw new Error('O manifesto ACP excede o limite ou não é um arquivo regular')
      const bounded = Buffer.alloc(256 * 1024 + 1)
      const {bytesRead} = await manifestHandle.read(bounded,0,bounded.byteLength,0)
      if (bytesRead > 256 * 1024) throw new Error('O manifesto ACP excede o limite')
      manifestBytes = bounded.subarray(0,bytesRead)
    } finally { await manifestHandle.close() }
    let candidate: unknown
    try { candidate = JSON.parse(manifestBytes.toString('utf8')) }
    catch { throw new Error('O manifesto ACP não é JSON válido') }
    const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex')
    try {
      const profile = await dz23AcpProfileCatalog.add(candidate, async review => {
        const consentOptions:MessageBoxOptions = {
          type:'warning', title:'Autorizar verificação de perfil ACP',
          message:'Revise a origem do manifesto antes de cadastrar este perfil.',
          detail:[
            `SHA-256 do manifesto: ${manifestSha256}`,
            `Imagem imutável: ${review.image}`,
            `Executável dentro do container: ${review.executable}`,
            `Cliente Docker: ${review.command}`,
            `Endpoint Docker local: ${review.dockerEndpoint}`,
            `Argumentos configurados: ${review.args.length} (valores omitidos)`,
            ...(review.cliAdapter ? [`CLI declarado: ${review.cliAdapter.catalogId} ${review.cliAdapter.version}`,
              `Binário CLI: ${review.cliAdapter.binaryPath}`,
              `SHA-256 CLI: ${review.cliAdapter.binarySha256}`,
              `Atestação: ${review.cliAdapter.attestation} (declaração local, sem autenticação do fornecedor)`] : []),
            'O Parallax confere o Docker local, o digest da imagem e o hash do executável declarado. Isso confirma consistência com o manifesto, não a identidade de quem publicou a imagem.',
            'A verificação criará um container parado, sem rede; não iniciará o agente, não fará pull nem chamada de modelo e tentará removê-lo ao final.',
            'Este consentimento cadastra o perfil para uso futuro. Uma missão ACP exigirá confirmação separada.',
          ].join('\n'),
          buttons:['Cancelar','Verificar e cadastrar'],defaultId:0,cancelId:0,noLink:true,
        }
        const consent = window ? await dialog.showMessageBox(window,consentOptions) : await dialog.showMessageBox(consentOptions)
        return consent.response === 1
      })
      return {cancelled:false as const,profile}
    } catch (error) {
      if (error instanceof Error && error.message === 'ACP profile enrollment cancelled') return {cancelled:true as const}
      throw error
    }
  })
  handle('dz23:acp-profiles:remove', async (event, profileId: string) => {
    if (typeof profileId !== 'string' || !/^parallax-acp-[a-f0-9]{32}$/.test(profileId)) throw new TypeError('Invalid ACP profile ID')
    const profile = (await dz23AcpProfileCatalog.list()).find(item => item.id === profileId)
    if (!profile) return false
    const window = BrowserWindow.fromWebContents(event.sender)
    const consentOptions:MessageBoxOptions = {
      type:'warning',title:'Remover perfil ACP',message:'Remover este perfil impede novas missões de selecioná-lo.',
      detail:`Perfil: ${profile.id}\nImagem: ${profile.image}\nExecutável: ${profile.executable}`,
      buttons:['Manter perfil','Remover'],defaultId:0,cancelId:0,noLink:true,
    }
    const consent = window ? await dialog.showMessageBox(window,consentOptions) : await dialog.showMessageBox(consentOptions)
    return consent.response === 1 ? withDz23AcpProfileMutation(async () => {
      if (await dz23AcpMissionBindings.referencesProfile(profileId)) {
        throw new Error('Este perfil está vinculado a uma missão ACP não finalizada. Finalize ou reconcilie a missão antes de removê-lo.')
      }
      return dz23AcpProfileCatalog.remove(profileId)
    }) : false
  })
  handle('dz23:missions:list', async (_event, projectId: string, limit?: number, cursor?: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    return listParallaxMissions({
      stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), project.project_id), projectId: project.project_id,
      runtimeRoot: dz23RuntimeRoot, limit, cursor,
    })
  })
  handle('dz23:missions:status', async (_event, projectId: string, missionId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    let status = await getParallaxMissionStatus({
      stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), project.project_id), projectId: project.project_id,
      missionId, runtimeRoot: dz23RuntimeRoot,
    })
    const active = dz23ProviderMissions.get(missionId)
    const activeAcp = dz23AcpMissions.get(missionId)
    const terminal = ['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'superseded'].includes(status.status)
    const hasStagedProposals = status.staged_proposals.length > 0
    if (active?.projectId === project.project_id && active.jobId && terminal) {
      if (hasStagedProposals) {
        if (!active.gatewayClosed) { await active.gateway.close(); active.gatewayClosed = true }
      } else {
        const closed = await active.session.close()
        if (closed.cleanupConfirmed) {
          if (!active.gatewayClosed) await active.gateway.close()
          dz23ProviderMissions.delete(missionId)
        }
      }
    }
    if (activeAcp?.projectId === project.project_id && activeAcp.jobId && terminal && !hasStagedProposals) {
      const closed = await activeAcp.session.close()
      if (closed.cleanupConfirmed) {
        dz23AcpMissions.delete(missionId)
        await dz23AcpMissionBindings.remove(project.project_id, missionId)
        dz23AcpRecoverySessions.delete(`${project.project_id}\0${missionId}`); acpRecoveryRoots.delete(`${project.project_id}\0${missionId}`)
      }
    }
    if (!activeAcp && terminal && !hasStagedProposals) {
      const recoveredKey = `${project.project_id}\0${missionId}`
      const recovered = dz23AcpRecoverySessions.get(recoveredKey)
      const closed = recovered ? await recovered.close() : {cleanupConfirmed:true,unresolvedMissionIds:[]}
      if (closed.cleanupConfirmed && await dz23AcpMissionBindings.get(project.project_id, missionId)) {
        await dz23AcpMissionBindings.remove(project.project_id, missionId)
        dz23AcpRecoverySessions.delete(recoveredKey); acpRecoveryRoots.delete(recoveredKey)
      }
    }
    if (terminal && hasStagedProposals) status = {...status, can_discard_staged_proposals: true}
    return status
  })
  handle('dz23:missions:can-resume-acp', async (_event, projectId: string, missionId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    const binding = await dz23AcpMissionBindings.get(project.project_id, missionId)
    if (!binding) return false
    const status = await getParallaxMissionStatus({
      stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
      projectId:project.project_id,missionId,runtimeRoot:dz23RuntimeRoot,
    })
    return !status.job_receipts_truncated && status.job_receipts.filter(receipt => receipt.status === 'paused').length === 1
  })
  handle('dz23:missions:memory-erasure-preview', async (_event, projectId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    getDz23RecoverySession(project.project_id, project.path)
    return dz23MemoryErasure.preview(project.project_id)
  })
  handle('dz23:missions:memory-erasure-confirm', async (event, projectId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    const preview = dz23MemoryErasure.getPendingPreview(project.project_id)
    if (!preview) throw new Error('A prévia expirou ou não existe. Gere uma nova prévia antes de confirmar.')
    if (preview.blocked) return dz23MemoryErasure.confirm(project.project_id, true)
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) throw new Error('A janela confiável não está disponível para confirmar o apagamento')
    const clean = (value: string) => value.replace(/[\r\n\0]/g, ' ').slice(0, 300)
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'warning', title: 'Apagar memória do Parallax deste projeto',
      message: `Apagar os dados de memória do projeto “${clean(project.name)}”?`,
      detail: `Escopo: memória e histórico de missões deste projeto registrado. Missões verificadas: ${preview.missions_checked}; jobs ativos: ${preview.active_jobs}; leases ativos: ${preview.live_leases}; estado ativo órfão: ${preview.orphaned_active_state ? 'sim' : 'não'}. Estado de backups automáticos: ${clean(preview.automatic_backups)}; os backups automáticos detectados serão reescritos pelo runtime. Backups manuais externos: NOT_VERIFIED. Os arquivos da pasta de trabalho não serão alterados. Esta prévia expira em ${preview.expires_in_seconds} segundos.`,
      buttons: ['Cancelar', 'Apagar memória do projeto'], defaultId: 0, cancelId: 0, noLink: true,
    } satisfies MessageBoxOptions)
    return dz23MemoryErasure.confirm(project.project_id, choice.response === 1)
  })
  handle('dz23:missions:handoff-export', async (event, projectId: string, missionId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/.test(missionId)) throw new TypeError('ID de missão inválido')
    const handoff = await getDz23RecoverySession(project.project_id, project.path).exportHandoff(missionId)
    if (handoff.project_id !== project.project_id || handoff.mission_id !== missionId) throw new Error('O handoff retornou outro escopo de projeto ou missão')
    const window = BrowserWindow.fromWebContents(event.sender)
    const safeMissionFilePart = missionId.replace(/[^A-Za-z0-9._-]/g,'_')
    const options = {title:'Exportar handoff da missão',buttonLabel:'Salvar handoff',
      defaultPath:join(app.getPath('documents'),`parallax-${project.project_id}-${safeMissionFilePart}-handoff.md`),
      filters:[{name:'Handoff Markdown',extensions:['md']}]}
    const choice = window ? await dialog.showSaveDialog(window,options) : await dialog.showSaveDialog(options)
    if (choice.canceled || !choice.filePath) return {status:'cancelled' as const}
    await writeFile(choice.filePath,handoff.markdown,'utf8')
    return {status:'saved' as const,path:choice.filePath}
  })
  handle('dz23:missions:inspect-context', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = {title:'Verificar contexto portátil', properties:['openFile'] as Array<'openFile'>,
      filters:[{name:'Contexto JSON',extensions:['json']}]}
    const choice = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    if (choice.canceled || choice.filePaths.length !== 1) return {status:'cancelled' as const}
    const file = await open(choice.filePaths[0], 'r')
    try {
      const info = await file.stat()
      if (!info.isFile() || info.size > CONTEXT_HANDOFF_MAX_BYTES) throw new RangeError('Arquivo de contexto inválido ou acima de 256 KiB')
      const buffer = Buffer.alloc(CONTEXT_HANDOFF_MAX_BYTES + 1)
      let offset = 0
      while (offset < buffer.length) {
        const {bytesRead} = await file.read(buffer, offset, buffer.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      return {status:'verified' as const, ...inspectPortableContextHandoff(buffer.subarray(0, offset))}
    } finally { await file.close() }
  })
  handle('dz23:missions:export-context', async (event, projectId: string, missionId: string, requestedFormat?: string) => {
    if (requestedFormat !== undefined && requestedFormat !== 'v1' && requestedFormat !== 'v2') throw new TypeError('Formato de contexto portátil inválido')
    const format = requestedFormat ?? 'v1'
    const project = await dz23ProjectRegistry.resolve(projectId)
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/.test(missionId)) throw new TypeError('ID de missão inválido')
    const status = await getParallaxMissionStatus({
      stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), project.project_id),
      projectId: project.project_id, missionId, runtimeRoot: dz23RuntimeRoot,
    })
    if (status.project_id !== project.project_id || status.mission_id !== missionId) throw new Error('A missão retornou um escopo inesperado')
    const window = BrowserWindow.fromWebContents(event.sender)
    const picked = window ? await dialog.showOpenDialog(window, {
      title: 'Selecionar arquivos para o pacote de contexto', defaultPath: project.path,
      properties: ['openFile','multiSelections'],
    }) : await dialog.showOpenDialog({
      title: 'Selecionar arquivos para o pacote de contexto', defaultPath: project.path,
      properties: ['openFile','multiSelections'],
    })
    if (picked.canceled || picked.filePaths.length === 0) return {status:'cancelled' as const}
    const allowedFiles = selectedWorkspaceFiles(project.path, picked.filePaths)
    const payload = await buildPortableContextHandoffFromWorkspace(project.path, {
      objective: status.goal,
      ...(format === 'v2' ? {handoffMode: HANDOFF_CONTEXT_ONLY} : {}),
      allowedFiles,
      pending: status.next_action.trim() ? [status.next_action] : [],
      references: [`missão:${missionId}`, `estado:${status.status}`],
    })
    const confirmation = {
      type: 'warning' as const, title: 'Revisar pacote de contexto portátil',
      message: `Exportar contexto da missão ${missionId} para um arquivo local?`,
      detail: `${payload.allowed_files.length} arquivo(s) selecionado(s); esquema ${payload.schema}; ${format === 'v2' ? `modo ${HANDOFF_CONTEXT_ONLY}` : 'formato legado V1, sem marcador explícito de modo no JSON'}; nenhuma sessão/transcrição nativa é transferida; diff${payload.diff_truncated ? ' truncado explicitamente em 128 KiB' : ''}; hash SHA-256 ${payload.sha256}. O pacote não será enviado para nenhum agente ou provedor. A redação de credenciais é heurística: revise o arquivo antes de compartilhá-lo.`,
      buttons: ['Cancelar','Salvar pacote JSON'], defaultId: 0, cancelId: 0, noLink: true,
    } satisfies MessageBoxOptions
    const consent = window ? await dialog.showMessageBox(window, confirmation) : await dialog.showMessageBox(confirmation)
    if (consent.response !== 1) return {status:'cancelled' as const}
    const safeMissionFilePart = missionId.replace(/[^A-Za-z0-9._-]/g,'_')
    const saveOptions = {title:'Salvar pacote de contexto portátil', buttonLabel:'Salvar pacote',
      defaultPath:join(app.getPath('documents'),`parallax-${project.project_id}-${safeMissionFilePart}-context${format === 'v2' ? '-v2' : ''}.json`),
      filters:[{name:'Pacote de contexto JSON',extensions:['json']}]}
    const choice = window ? await dialog.showSaveDialog(window, saveOptions) : await dialog.showSaveDialog(saveOptions)
    if (choice.canceled || !choice.filePath) return {status:'cancelled' as const}
    await writeFile(choice.filePath, serializePortableContextHandoff(payload), 'utf8')
    return portableContextHandoffExportReceipt({path:choice.filePath,payload,files:payload.allowed_files.length,diffTruncated:payload.diff_truncated})
  })
  handle('dz23:missions:export-proposals', async (event, projectId: string, missionId: string, expectedDigest: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    const options = {
      title: 'Exportar propostas para revisão', buttonLabel: 'Exportar',
      defaultPath: join(app.getPath('documents'), `parallax-${project.project_id}-${missionId}-proposals.json`),
      filters: [{name: 'Pacote de revisão JSON', extensions: ['json']}],
    }
    const window = BrowserWindow.fromWebContents(event.sender)
    return saveStagedProposalReviewBundle({
      readStatus: () => getParallaxMissionStatus({
        stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), project.project_id), projectId: project.project_id,
        missionId, runtimeRoot: dz23RuntimeRoot,
      }),
      expectedDigest,
      choosePath: async () => {
        const choice = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
        return choice.canceled ? null : choice.filePath ?? null
      },
      writeContent: (path, content) => writeFile(path, content, 'utf8'),
    })
  })
  handle('dz23:missions:discard-proposals', async (_event, projectId: string, missionId: string, expectedDigest: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    const active = dz23ProviderMissions.get(missionId)
    const activeAcp = dz23AcpMissions.get(missionId)
    const receipt = await discardParallaxMissionProposals({
      stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), project.project_id),
      projectId: project.project_id, missionId, expectedDigest, runtimeRoot: dz23RuntimeRoot,
    })
    if (active?.projectId !== project.project_id && activeAcp?.projectId !== project.project_id) return {...receipt, runtime_cleanup_confirmed: true}
    if (active?.projectId === project.project_id && !active.gatewayClosed) { await active.gateway.close(); active.gatewayClosed = true }
    const session = active?.projectId === project.project_id ? active.session : activeAcp!.session
    const closed = await session.close().catch(() => ({cleanupConfirmed: false, unresolvedMissionIds: [missionId]}))
    if (closed.cleanupConfirmed) {
      if (active?.projectId === project.project_id) dz23ProviderMissions.delete(missionId)
      if (activeAcp?.projectId === project.project_id) {
        dz23AcpMissions.delete(missionId)
        await dz23AcpMissionBindings.remove(project.project_id, missionId)
        dz23AcpRecoverySessions.delete(`${project.project_id}\0${missionId}`); acpRecoveryRoots.delete(`${project.project_id}\0${missionId}`)
      }
    }
    return {...receipt, runtime_cleanup_confirmed: closed.cleanupConfirmed}
  })
  handle('dz23:missions:start-provider', async (event, request: unknown) =>
    performDz23ProviderMissionRequest(request,randomUUID(),undefined,event.sender))
  handle('dz23:missions:start-acp', async (event, request: unknown) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) throw new Error('A janela confiável não está disponível para autorizar a missão ACP')
    return startDz23AcpMission(request)
  })
  handle('dz23:missions:cancel', async (_event, projectId: string, missionId: string) => cancelDz23Mission(projectId,missionId))
  handle('dz23:missions:pause', async (_event, projectId: string, missionId: string) => pauseDz23Mission(projectId,missionId))
  handle('dz23:missions:resume', async (event, projectId: string, missionId: string) =>
    resumeDz23Mission(projectId,missionId,BrowserWindow.fromWebContents(event.sender)))
  handle('dz23:missions:pending-starts', async (_event, projectId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    const session = getDz23RecoverySession(project.project_id, project.path)
    return (await session.pendingStarts()).map(({mission_id, created_at}) => ({mission_id, created_at}))
  })
  handle('dz23:missions:reconcile-start', async (_event, projectId: string, missionId: string) => {
    const project = await dz23ProjectRegistry.resolve(projectId)
    const active = dz23ProviderMissions.get(missionId)
    const activeAcp = dz23AcpMissions.get(missionId)
    const binding = await dz23AcpMissionBindings.get(project.project_id, missionId)
    const session = active?.projectId === project.project_id ? active.session
      : activeAcp?.projectId === project.project_id ? activeAcp.session
      : binding ? await getDz23AcpRecoverySession(project.project_id, project.path, missionId)
      : getDz23RecoverySession(project.project_id, project.path)
    const result = await session.reconcileStart(missionId)
    if (active?.projectId === project.project_id && result.outcome === 'admitted' && result.jobs.length === 1) {
      active.jobId = result.jobs[0].job_id
    }
    if (activeAcp?.projectId === project.project_id && result.outcome === 'admitted' && result.jobs.length === 1) activeAcp.jobId = result.jobs[0].job_id
    return {...result, cancellable: (active?.projectId === project.project_id || activeAcp?.projectId === project.project_id) && result.outcome === 'admitted' && result.jobs.length === 1}
  })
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

  // DZ23 runtime: the grant is scoped to the selected project, but it includes
  // project-memory writes and mission controls. The renderer must disclose that
  // scope and sensitive controls must use a confirmed main-process path.
  handle('agent-runtime:status', () => ({
    connected: Boolean(agentRuntimeHost),
    busy: agentRuntimeBusy,
    workspace: agentRuntimeWorkspace,
  }))
  handle('agent-runtime:tools', () => visibleAgentRuntimePanelTools(agentRuntimeHost?.listTools() ?? []))
  registerAgentRuntimeMissionIpc((channel, fn) => {
    if (channel !== 'agent-runtime:mission-readiness') return handle(channel, fn)
    handle(channel, async (event, ...args) => {
      const initial = await fn(event, ...args) as import('./agent-runtime-ipc').AgentRuntimeMissionReadiness
      const host = agentRuntimeHost
      const workspace = agentRuntimeWorkspace
      if (!host || !workspace || initial.projectId !== workspace.projectId) return initial
      const checks = initial.checks.map(check => ({...check}))
      const pass = (id: string, detail: string) => {
        const check = checks.find(item => item.id === id)
        if (check) { check.status = 'pass'; check.detail = detail }
      }
      try {
        const project = await resolveSelectedParallaxProject()
        if (project && project.path === workspace.path) {
          pass('dispatch_permission', 'Projeto registrado; o fluxo dedicado ACP exige consentimento nativo antes do despacho.')
          // Generic readiness has no selected profile IDs. Actual dispatch verifies
          // the exact executor and reviewer again after native consent.
          pass('execution_route', 'A rota ACP local exige seleção e verificação dos perfis específicos no despacho. Cota de CLI não garante custo monetário.')
        }
      } catch {
        // Failed inspection leaves the corresponding checks blocked.
      }
      if (agentRuntimeHost !== host || agentRuntimeWorkspace !== workspace) {
        return {ready: false, checks: [{id: 'workspace', status: 'blocked', detail: 'O workspace mudou durante a verificação.'}]}
      }
      return {...initial, checks, ready: checks.every(check => check.status === 'pass')}
    })
  }, {
    getHost: () => agentRuntimeHost,
    getWorkspace: () => agentRuntimeWorkspace,
    getAcpCatalog: () => ({
      list: () => dz23AcpProfileCatalog.list(),
      resolve: async id => {
        const profile = await dz23AcpProfileCatalog.resolve(id)
        if (typeof profile.id !== 'string') throw new Error('Identidade do perfil ACP inválida.')
        return {id: profile.id}
      },
    }),
    grantId: AGENT_RUNTIME_GRANT,
    acquire: () => {
      if (agentRuntimeBusy) throw new Error('Outra operação do runtime já está em andamento.')
      agentRuntimeBusy = true
    },
    release: () => { agentRuntimeBusy = false },
    confirmMissionResume: async (workspace, jobId) => {
      if (!mainWindow || mainWindow.isDestroyed()) return false
      const decision = await dialog.showMessageBox(mainWindow, {
        type:'warning', title:'Confirmar retomada da missão', message:'Retomar esta execução?',
        detail:`Projeto: ${workspace.displayName}\nExecução: ${jobId}\nA retomada pode iniciar chamadas faturáveis a provedores conforme os limites do runtime.`,
        buttons:['Manter pausada','Retomar execução'], defaultId:0, cancelId:0, noLink:true,
      })
      return decision.response === 1
    },
    confirmMissionControl: async (action, workspace, jobId) => {
      if (!mainWindow || mainWindow.isDestroyed()) return false
      const isPause = action === 'pause'
      const decision = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: isPause ? 'Confirmar pausa da missão' : 'Confirmar cancelamento da missão',
        message: isPause ? 'Autorizar a pausa desta execução?' : 'Autorizar o cancelamento desta execução?',
        detail: `Projeto: ${workspace.displayName}\nExecução: ${jobId}\n${isPause
          ? 'A pausa será aplicada no próximo ponto seguro do runtime.'
          : 'Chamadas já enviadas a provedores podem continuar gerando custos.'}`,
        buttons: ['Manter sem alteração', isPause ? 'Pausar execução' : 'Cancelar execução'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      return decision.response === 1
    },
    getMissionReadiness: () => ({
      ready: false,
      checks: [
        {id: 'workspace', status: 'pass' as const, detail: 'Workspace selecionado pelo processo principal.'},
        {id: 'acp_executor', status: 'blocked' as const, detail: 'A verificação local dos perfis ACP ainda não foi concluída.'},
        {id: 'process_isolation', status: 'blocked' as const, detail: 'O isolamento depende da verificação dos perfis ACP.'},
        {id: 'execution_route', status: 'blocked' as const, detail: 'A rota de execução ainda não foi verificada.'},
        {id: 'dispatch_permission', status: 'blocked' as const, detail: 'O despacho ACP exige projeto registrado e consentimento nativo.'},
      ],
    }),
  })
  handle('agent-runtime:select-workspace', async (event) => {
    if (agentRuntimeBusy) throw new Error('Aguarde a operação atual terminar antes de trocar o workspace.')
    const parent = BrowserWindow.fromWebContents(event.sender)
    const authorizationOptions: MessageBoxOptions = {
      type: 'info',
      title: 'Autorizar o runtime local de agentes',
      message: 'Revise o acesso antes de escolher uma pasta.',
      detail: [
        'O runtime poderá ler arquivos e metadados Git dentro da pasta escolhida.',
        'A memória de agentes vinculada ao projeto poderá ser lida e atualizada.',
        'O runtime poderá consultar missões. Pausar, cancelar, reclamar ou liberar uma missão exige confirmação.',
        'Esta autorização não permite escrita direta nos arquivos do workspace e não entrega automaticamente credenciais OAuth, API ou CLI ao runtime.',
        'Se você usar o revisor CLI, ele receberá somente o texto de revisão e as evidências incluídas nele, sem acesso aos arquivos do workspace. A CLI usa sua própria sessão local e pode consumir a cota da sua conta.',
        'A execução ACP permanece bloqueada enquanto executor, isolamento e limite de custo não forem verificados.',
      ].join('\n\n'),
      buttons: ['Cancelar', 'Continuar para escolher pasta'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    }
    const authorization = parent
      ? await dialog.showMessageBox(parent, authorizationOptions)
      : await dialog.showMessageBox(authorizationOptions)
    if (authorization.response !== 1) return null
    const options: OpenDialogOptions = {
      title: 'Selecionar workspace para o runtime de agentes',
      buttonLabel: 'Selecionar workspace',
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
      cliExecutor: createCliMissionExecutor(cliAgents),
      cliInventory: () => listCliMissionAdapterStatus(cliAgents),
      // Only the explicit DZ23_SANDBOX_* allowlist is copied into the runtime; the process environment is never inherited wholesale.
      sandboxEnvironment:process.env,
      grants: {
        [AGENT_RUNTIME_GRANT]: {
          scopes: ['workspace:read', 'git:read', 'provider:discover', 'memory:read', 'memory:write', 'mission:control', 'mission:lease', 'mission:reconcile', 'cli:execute'],
          projectIds: [projectId],
          workspaceRoots: [workspacePath],
          tools: AGENT_RUNTIME_TOOLS,
        },
        [AGENT_RUNTIME_BILLABLE_GRANT]: {
          scopes: ['workspace:read', 'git:read', 'memory:read', 'memory:write', 'mission:control', 'provider:discover', 'delegate:execute'],
          projectIds: [projectId],
          workspaceRoots: [workspacePath],
          tools: ['delegate', 'consensus', 'swarm_run'],
        },
        [AGENT_SYSTEM_INVENTORY_GRANT]: {
          scopes: ['admin:inventory'],
          projectIds: [],
          workspaceRoots: [],
          tools: ['budget_system_reservations_list'],
        },
        [AGENT_SYSTEM_RECONCILE_OPEN_GRANT]: {
          scopes: ['budget:reconcile'],
          projectIds: [],
          workspaceRoots: [],
          tools: ['budget_system_reconcile'],
        },
        [AGENT_SYSTEM_RECONCILE_DECIDE_GRANT]: {
          scopes: ['budget:reconcile', 'budget:reconcile:approve'],
          projectIds: [],
          workspaceRoots: [],
          tools: ['budget_system_reconcile_decide'],
        },
        [AGENT_MISSION_RECONCILE_OPEN_GRANT]: {
          scopes: ['memory:write', 'mission:reconcile'],
          projectIds: [projectId],
          workspaceRoots: [],
          tools: ['mission_task_reconciliation_open'],
        },
        [AGENT_MISSION_RECONCILE_DECIDE_GRANT]: {
          scopes: ['memory:write', 'mission:reconcile', 'mission:reconcile:approve'],
          projectIds: [projectId],
          workspaceRoots: [],
          tools: ['mission_task_reconciliation_decide'],
        },
        [AGENT_MISSION_TASK_REDRIVE_GRANT]: {
          scopes: ['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute'],
          projectIds: [projectId],
          workspaceRoots: [],
          tools: ['mission_task_reconciliation_redrive', 'mission_task_dlq_redrive'],
        },
        [AGENT_MEMORY_ERASE_PREVIEW_GRANT]: {
          scopes: ['memory:read', 'memory:erase'],
          projectIds: [projectId],
          workspaceRoots: [],
          tools: ['memory_erase_preview'],
        },
        [AGENT_MEMORY_ERASE_CONFIRM_GRANT]: {
          scopes: ['memory:erase'],
          projectIds: [projectId],
          workspaceRoots: [],
          tools: ['memory_erase_confirm'],
        },
        [AGENT_SANDBOX_EXECUTE_GRANT]: {
          scopes:['sandbox:execute'],projectIds:[projectId],workspaceRoots:[workspacePath],tools:['patch_validate'],
        },
        [AGENT_SANDBOX_APPROVE_GRANT]: {
          scopes:['sandbox:approve'],projectIds:[projectId],workspaceRoots:[workspacePath],tools:['patch_validate_approve'],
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
    if (name === 'cli_mission_review_start' || name === 'cli_mission_patch_start' || name === 'cli_mission_patch_audit_start') {
      const patchMode = name === 'cli_mission_patch_start'
      const patchAuditMode = name === 'cli_mission_patch_audit_start'
      const host = agentRuntimeHost
      const selected = agentRuntimeWorkspace
      if (!args || typeof args !== 'object' || Array.isArray(args) || !mainWindow || mainWindow.isDestroyed()) throw new Error('A solicitação CLI não está disponível.')
      agentRuntimeBusy = true
      try {
        const consentedStart = patchMode ? runConsentedCliMissionPatch : patchAuditMode ? runConsentedCliPatchAudit : runConsentedCliMissionReview
        return await consentedStart({host,cliAgents,workspace:selected,grantId:AGENT_RUNTIME_GRANT,
          request:args as unknown as CliPatchStartRequest & CliPatchAuditRequest,
          confirm:async disclosure=>{
            const consent=await dialog.showMessageBox(mainWindow!,{type:'warning',title:patchMode?'Autorizar proposta de patch por CLI':patchAuditMode?'Autorizar auditoria independente do diff':'Autorizar revisão independente por CLI',
              message:patchMode?`Enviar a tarefa e as evidências selecionadas para ${disclosure.cliName} gerar uma proposta de diff?`:patchAuditMode?`Enviar o diff vinculado à missão de origem para ${disclosure.cliName} auditar?`:`Enviar o texto desta revisão para ${disclosure.cliName}?`,
              detail:`Projeto: ${disclosure.projectName}\nMissão: ${disclosure.missionId}\nCLI local: ${disclosure.cliName} (${disclosure.cliId})${disclosure.version ? ` ${disclosure.version}` : ''}\nTexto enviado: ${disclosure.promptChars} caracteres\nSHA-256 do texto: ${disclosure.promptSha256}\n\nO adaptador Parallax fornece somente o texto informado e os arquivos explicitamente selecionados; não fornece caminho do workspace nem ferramentas de escrita. A CLI retorna uma proposta textual de diff; o runtime deverá validá-la separadamente em sandbox antes de qualquer integração. O processo CLI ainda executa com as permissões normais do usuário do sistema operacional. A CLI usa a própria sessão local, que pode consumir cota ou gerar cobrança conforme a conta/CLI. Nenhum fallback para API/OAuth será feito.`,
              buttons:['Cancelar','Enviar uma vez'],defaultId:0,cancelId:0,noLink:true})
            return consent.response===1
          },
          isWorkspaceCurrent:()=>agentRuntimeWorkspace?.projectId===selected.projectId&&agentRuntimeWorkspace?.path===selected.path})
      } finally {agentRuntimeBusy = false}
    }
    if(name==='cli_patch_prepare') {
      const host=agentRuntimeHost
      const selected=agentRuntimeWorkspace
      const projectId=args?.project_id
      const missionId=args?.mission_id
      const sourceSha256=args?.source_sha256
      if(!host||!selected||!mainWindow||mainWindow.isDestroyed()||projectId!==selected.projectId
          ||typeof missionId!=='string'||!/^cli-patch-[A-Za-z0-9-]{8,64}$/.test(missionId)
          ||typeof sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(sourceSha256)
          ||!host.listTools().some((tool:{name:string})=>tool.name==='cli_mission_patch_read')) {
        throw new Error('CLI patch preparation requires the selected project and an authenticated patch artifact.')
      }
      const selectedProjectId=selected.projectId
      const selectedPath=selected.path
      agentRuntimeBusy=true
      try {
        const raw=await host.executeTool('cli_mission_patch_read',{project_id:selectedProjectId,mission_id:missionId,task_id:'cli-patch'},AGENT_RUNTIME_GRANT)
        if(raw?.ok===false) throw new Error('The runtime could not read the requested CLI patch artifact.')
        const artifact=raw?.value as {project_id?:unknown;mission_id?:unknown;task_id?:unknown;content?:unknown;sha256?:unknown;chars?:unknown}|undefined
        if(artifact?.project_id!==selectedProjectId||artifact.mission_id!==missionId||artifact.task_id!=='cli-patch'
            ||typeof artifact.content!=='string'||artifact.content.length>64_000||artifact.sha256!==sourceSha256
            ||artifact.chars!==artifact.content.length||createHash('sha256').update(artifact.content,'utf8').digest('hex')!==sourceSha256) {
          throw new Error('The CLI patch artifact changed or does not match its mission and approved digest.')
        }
        const snapshot=await readCliPatchBaseSnapshot(selectedPath,artifact.content)
        const proposal=parseCliUnifiedDiff(artifact.content,snapshot.baseFiles)
        if(agentRuntimeWorkspace?.projectId!==selectedProjectId||agentRuntimeWorkspace?.path!==selectedPath) {
          throw new Error('The selected project changed while the CLI patch was being prepared.')
        }
        const preparation=cliPatchPreparations.remember({projectId:selectedProjectId,workspacePath:selectedPath,missionId,
          patchSha256:sourceSha256,head:snapshot.head})
        return {ok:true,value:{status:'prepared_for_review',project_id:selectedProjectId,mission_id:missionId,patch_sha256:sourceSha256,base_head:snapshot.head,
          preparation_expires_at:preparation.expiresAt,files:proposal.files.map(file=>({path:file.path,operation:file.operation,base_sha256:file.baseSha256??null,
            proposed_sha256:file.proposedSha256??null,proposed_chars:file.proposedContent?.length??0}))}}
      } catch(error) {
        return {ok:false,error:{code:'cli_patch_prepare_failed',message:error instanceof Error?error.message:'Could not prepare CLI patch.'}}
      } finally {agentRuntimeBusy=false}
    }
    if (!isAgentRuntimePanelTool(name)) throw new Error('Esta ferramenta exige o fluxo dedicado de confirmação e não pode ser chamada pelo painel genérico.')
    const tool = agentRuntimeHost.listTools().find((candidate: { name: string }) => candidate.name === name)
    if (!tool) throw new Error('A ferramenta não está autorizada para o workspace atual.')
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Os argumentos devem ser um objeto.')
    agentRuntimeBusy = true
    try {
      return await callAgentRuntimePanelTool({
        host: agentRuntimeHost,
        workspace: agentRuntimeWorkspace,
        grantId: AGENT_RUNTIME_GRANT,
        name,
        args,
        confirm: async (action, workspace, missionId, identity) => {
          if (!mainWindow || mainWindow.isDestroyed()) return false
          const isClaim = action === 'mission_claim'
          const decision = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            title: isClaim ? 'Confirmar reserva da missão' : 'Confirmar liberação da missão',
            message: isClaim ? 'Autorizar esta reserva de missão?' : 'Autorizar esta liberação de missão?',
            detail: `Projeto: ${workspace.displayName}\nMissão: ${missionId}\nIdentidade: ${identity === undefined ? '(não informada)' : JSON.stringify(identity)}\n${isClaim
              ? 'A missão ficará vinculada à identidade informada até a expiração ou liberação da reserva.'
              : 'A reserva atual desta missão será liberada.'}`,
            buttons: ['Não alterar', isClaim ? 'Reservar missão' : 'Liberar missão'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          })
          return decision.response === 1
        },
      })
    } finally {
      agentRuntimeBusy = false
    }
  })

  handle('provider-bridge:call', async (event, method: ProviderBridgeMethod, args: unknown[]) => {
    if (typeof method !== 'string' || !PROVIDER_BRIDGE_METHODS.has(method)) {
      throw new Error('Operação do gateway não autorizada.')
    }
    validateProviderBridgeArgumentLimit(method, args)
    if (method === 'oauth_set_cli_refresh_writeback') {
      return runProviderBridgeCliWritebackIpc(event.sender, args, {
        getTrustedWindow: () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : null,
        confirm: async (window, provider) => (await dialog.showMessageBox(window, {
          type: 'warning', buttons: ['Cancelar', 'Autorizar'], defaultId: 0, cancelId: 0,
          message: `Permitir atualização da sessão CLI de ${provider}?`,
          detail: 'Tokens OAuth renovados poderão ser gravados no arquivo de credenciais da CLI. Você pode revogar esta autorização nas configurações.',
        })).response === 1,
        setWriteback: (provider, enabled) => mutateProviderRuntime(() => ensureProviderBridgeHost().setOAuthCliRefreshWriteback(provider, enabled)),
      })
    }
    if (method === 'refresh_provider_catalog') {
      if (args.length !== 1 || typeof args[0] !== 'string' || !args[0].length || args[0].length > 100) throw new Error('Perfil inválido.')
      if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) throw new Error('Janela não autorizada.')
      const response = await dialog.showMessageBox(mainWindow, {
        type: 'question', buttons: ['Cancelar', 'Atualizar catálogo'], defaultId: 0, cancelId: 0,
        message: 'Consultar o provedor e substituir o catálogo deste perfil?',
        detail: 'As credenciais serão preservadas. O catálogo dos aplicativos conectados poderá ser atualizado.',
      })
      if (response.response !== 1) return { ok: false, cancelled: true }
    } else if (method === 'routing_set') {
      if (args.length !== 2 || typeof args[0] !== 'boolean' || !Number.isInteger(args[1]) ||
          Number(args[1]) < 1 || Number(args[1]) > 5) throw new Error('Política de roteamento inválida.')
      if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) throw new Error('Janela não autorizada.')
      const response = await dialog.showMessageBox(mainWindow, {
        type: 'warning', buttons: ['Cancelar', 'Confirmar'], defaultId: 0, cancelId: 0,
        message: 'Alterar encaminhamento entre provedores?',
        detail: 'Quando habilitado, uma falha transitória pode enviar o mesmo contexto a outro provedor configurado.',
      })
      if (response.response !== 1) return { ok: false, cancelled: true }
    } else if (method === 'results_save') {
      return runProviderBridgeResultSaveIpc(event.sender, args, {
        getTrustedWindow: () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : null,
        confirm: async window => (await dialog.showMessageBox(window, {
          type: 'warning', buttons: ['Cancelar', 'Guardar resultado'], defaultId: 0, cancelId: 0,
          message: 'Guardar este resultado localmente?', detail: 'O conteúdo será redigido e armazenado conforme a política de resultados.',
        })).response === 1,
        save: (...values) => ensureProviderBridgeHost().call('results_save', ...values),
      })
    } else if (method === 'results_set_enabled' || method === 'results_delete' || method === 'results_export') {
      if (args.length !== 1 || (method === 'results_set_enabled' ? typeof args[0] !== 'boolean' :
          typeof args[0] !== 'string' || !/^[a-f0-9]{16}$/.test(args[0]))) throw new Error('Operação de resultado inválida.')
      if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) throw new Error('Janela não autorizada.')
      const confirmation = await dialog.showMessageBox(mainWindow, {
        type: 'warning', buttons: ['Cancelar', 'Confirmar'], defaultId: 0, cancelId: 0,
        message: method === 'results_delete' ? 'Excluir este resultado local?' :
          method === 'results_export' ? 'Exportar este resultado local?' : 'Alterar armazenamento de resultados?',
        detail: method === 'results_delete' ? 'A exclusão não pode ser desfeita.' :
          'Resultados podem conter informações privadas. Confirme somente se deseja esta operação.',
      })
      if (confirmation.response !== 1) return { ok: false, cancelled: true }
    } else if (method === 'results_read') {
      if (args.length !== 1 || typeof args[0] !== 'string' || !/^[a-f0-9]{16}$/.test(args[0])) throw new Error('Resultado inválido.')
    } else if (method === 'proxy_auth_create' || method === 'proxy_auth_revoke') {
      const allowedScopes = ['inference', 'models:read', 'results:read']
      if (typeof args[0] !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(args[0]) ||
          (method === 'proxy_auth_create' && ['default', 'claude-code', 'claude-desktop', 'codex'].includes(args[0].toLowerCase())) ||
          (method === 'proxy_auth_create' && (args.length !== 2 || !Array.isArray(args[1]) ||
            !args[1].length || args[1].some(scope => !allowedScopes.includes(String(scope))))) ||
          (method === 'proxy_auth_revoke' && args.length !== 1)) {
        throw new Error('Credencial de cliente inválida.')
      }
      if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
        throw new Error('Janela não autorizada.')
      }
      const confirmation = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['Cancelar', method === 'proxy_auth_create' ? 'Criar credencial' : 'Revogar credencial'],
        defaultId: 0, cancelId: 0,
        message: method === 'proxy_auth_create' ? 'Autorizar novo cliente do gateway?' : 'Revogar acesso deste cliente?',
        detail: method === 'proxy_auth_create' ? 'O segredo será exibido uma única vez. O cliente terá acesso aos escopos selecionados.' : 'O cliente perderá acesso ao gateway local.',
      })
      if (confirmation.response !== 1) return { ok: false, cancelled: true }
    } else if (method === 'add_provider') {
      const provider = args[0]
      if (!provider || typeof provider !== 'object' || Array.isArray(provider)) throw new Error('Configuração do provedor inválida.')
      const p = provider as Record<string, unknown>
      const stringFields = ['name', 'base_url', 'api_key', 'models_raw', 'protocol', 'env_key', 'cookie']
      for (const field of stringFields) {
        const limit = field === 'api_key' ? 16_384 : field === 'cookie' ? 32_768 : 32_768
        if (p[field] !== undefined && (typeof p[field] !== 'string' || p[field].length > limit)) {
          throw new Error(`Campo inválido: ${field}.`)
        }
      }
      if (p.auth !== undefined && (!p.auth || typeof p.auth !== 'object' || Array.isArray(p.auth))) throw new Error('Configuração OAuth inválida.')
    } else if (method === 'update_provider') {
      if (typeof args[0] !== 'string' || args[0].length < 1 || args[0].length > 100 || !args[1] || typeof args[1] !== 'object' || Array.isArray(args[1])) {
        throw new Error('Atualização do provedor inválida.')
      }
      const update = args[1] as Record<string, unknown>
      const allowed = new Set(['name', 'base_url', 'api_key', 'models_raw', 'protocol', 'env_key', 'cookie'])
      if (Object.keys(update).some(field => !allowed.has(field))) throw new Error('Atualização contém campos não autorizados.')
      for (const [field, value] of Object.entries(update)) {
        const limit = field === 'name' ? 100 : field === 'api_key' ? 16_384 : field === 'cookie' ? 32_768 : field === 'base_url' ? 2_048 : 32_768
        if (typeof value !== 'string' || value.length > limit) throw new Error(`Campo inválido: ${field}.`)
      }
    } else if (method === 'set_active_model' || method === 'provider_detail' || method === 'remove_provider' || method === 'oauth_status' || method === 'oauth_refresh') {
      if (typeof args[0] !== 'string' || args[0].length > 512) throw new Error('Identificador de provedor/modelo inválido.')
    } else if (method === 'oauth_set_credential_mode') {
      if (args.length !== 2 || typeof args[0] !== 'string' || args[0].length < 1 || args[0].length > 100 || !['parallax', 'cli-consented'].includes(String(args[1]))) {
        throw new Error('Origem de credencial OAuth inválida.')
      }
    } else if (method === 'import_dsh_providers') {
      if ((args.length !== 1 && args.length !== 2) || (args.length === 2 && typeof args[1] !== 'boolean') ||
          !Array.isArray(args[0]) || args[0].length < 1 || args[0].length > 50 ||
          args[0].some(name => typeof name !== 'string' || name.length < 1 || name.length > 100)) {
        throw new Error('Seleção de perfis DSH inválida.')
      }
    } else if (method === 'fetch_models' || method === 'test_provider') {
      if ((args.length !== 2 && args.length !== 4) || typeof args[0] !== 'string' || args[0].length > 2_048 ||
          typeof args[1] !== 'string' || args[1].length > 32_768 ||
          (args.length === 4 && (typeof args[2] !== 'string' || !['api_key', 'cookie'].includes(args[2]) ||
            typeof args[3] !== 'string' || args[3].length > 100))) {
        throw new Error('Parâmetros de descoberta/teste do provedor inválidos.')
      }
    } else if (method === 'set_setting') {
      if (args.length !== 2 || typeof args[0] !== 'string' || !['close_to_tray', 'start_with_windows'].includes(args[0]) || typeof args[1] !== 'boolean') {
        throw new Error('Preferência do gateway inválida.')
      }
      if (args[0] === 'start_with_windows' && process.platform !== 'win32') {
        throw new Error('Iniciar com o sistema está disponível somente no Windows.')
      }
    } else if (method === 'get_settings') {
      if (args.length !== 0) throw new Error('Esta operação não aceita argumentos.')
    } else if (method === 'add_oauth_provider') {
      if (typeof args[0] !== 'string' || !['codex', 'claude', 'gemini'].includes(args[0])) throw new Error('Perfil OAuth não autorizado.')
    } else if (args.length !== 0) {
      throw new Error('Esta operação não aceita argumentos.')
    }
    if (method === 'oauth_set_credential_mode') {
      const providerName = args[0] as string
      const credentialMode = args[1] as ProviderBridgeOAuthCredentialMode
      return runProviderBridgeOAuthModeIpc(event, providerName, credentialMode, {
        getTrustedWindow: () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : null,
        showNativeConfirmation: async (window, name) => {
          const response = await dialog.showMessageBox(window, {
            type: 'warning',
            buttons: ['Cancelar', 'Autorizar leitura'],
            defaultId: 0,
            cancelId: 0,
            title: 'Autorizar leitura da sessão CLI',
            message: `Permitir ao Parallax ler a sessão local de ${name}?`,
            detail: 'As próximas solicitações de inferência poderão usar esta conta. Tokens renovados ficam no keyring do Parallax; o arquivo da CLI não será alterado. Você pode revogar o acesso nas configurações.',
          })
          return response.response === 1
        },
        setCredentialMode: (name, mode) => mutateProviderRuntime(() => ensureProviderBridgeHost().call('oauth_set_credential_mode', name, mode)) as Promise<{
          ok: true; cancelled?: false; auth?: unknown
        } | {ok: false; error: string}>,
      })
    }
    if (method === 'remove_provider' && typeof args[0] === 'string') {
      const state = pendingProviderOAuth.get(args[0])
      if (state) {
        pendingProviderOAuth.delete(args[0])
        await ensureProviderBridgeHost().cancelOAuth(state)
      }
    }
    if (method === 'set_setting') {
      const key = args[0] as 'close_to_tray' | 'start_with_windows'
      const value = args[1] as boolean
      const loginItemArgs = app.isPackaged ? ['--autostart'] : [app.getAppPath(), '--autostart']
      const previousLoginSetting = key === 'start_with_windows'
        ? app.getLoginItemSettings({ path: process.execPath, args: loginItemArgs }).openAtLogin
        : undefined
      if (key === 'start_with_windows') {
        try {
          app.setLoginItemSettings({ openAtLogin: value, path: process.execPath, args: loginItemArgs })
          const applied = app.getLoginItemSettings({ path: process.execPath, args: loginItemArgs }).openAtLogin === value
          if (!applied) throw new Error('O Windows não confirmou a alteração de inicialização do Parallax.')
        } catch (error) {
          app.setLoginItemSettings({ openAtLogin: previousLoginSetting === true, path: process.execPath, args: loginItemArgs })
          throw error
        }
      }
      try {
        const result = await ensureProviderBridgeHost().call(method, ...args) as { ok?: boolean; settings?: Record<string, boolean> }
        if (result.ok !== true) throw new Error('Não foi possível salvar a preferência do Parallax.')
        if (result.settings) {
          parallaxDesktopSettings = {
            close_to_tray: result.settings.close_to_tray === true,
            start_with_windows: result.settings.start_with_windows === true,
          }
          syncParallaxTray()
        }
        return result
      } catch (error) {
        if (key === 'start_with_windows') {
          app.setLoginItemSettings({ openAtLogin: previousLoginSetting === true, path: process.execPath, args: loginItemArgs })
        }
        throw error
      }
    }
    const result = PROVIDER_CATALOG_MUTATIONS.has(method)
      ? await mutateProviderRuntime(() => ensureProviderBridgeHost().call(method, ...args))
      : await ensureProviderBridgeHost().call(method, ...args)
    if (method === 'get_settings' && result && typeof result === 'object') {
      const loginItemArgs = app.isPackaged ? ['--autostart'] : [app.getAppPath(), '--autostart']
      return { ...(result as Record<string, unknown>), autostart_supported: process.platform === 'win32',
        autostart: process.platform === 'win32' && app.getLoginItemSettings({ path: process.execPath, args: loginItemArgs }).openAtLogin }
    }
    if (method === 'state' && agentRuntimeHost) await mutateProviderRuntime.synchronize()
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
  handle('provider-bridge:desktop-target-activate', async (event, target: unknown, mode: unknown) => {
    if (typeof target !== 'string' || !PROVIDER_BRIDGE_DESKTOP_TARGETS.has(target as DesktopTargetId)) throw new Error('Destino de desktop não autorizado.')
    if (mode !== 'bridge' && mode !== 'original') throw new Error('Modo de ativação não autorizado.')
    const targetName = target === 'claude_code' ? 'Claude Code' : target === 'claude_desktop' ? 'Claude Desktop' : 'Codex Desktop'
    const window = BrowserWindow.fromWebContents(event.sender)
    const response = window
      ? await dialog.showMessageBox(window, {
        type: 'warning', buttons: ['Cancelar', mode === 'bridge' ? 'Ativar gateway e abrir' : 'Restaurar modo original e abrir'], defaultId: 0, cancelId: 0,
        title: `${mode === 'bridge' ? 'Ativar AI Bridge' : 'Restaurar modo original'} — ${targetName}`,
        message: `O Parallax pode alterar a configuração e abrir ou reiniciar o ${targetName}.`,
        detail: mode === 'bridge'
          ? 'A ativação consulta a lista de modelos do provedor ativo antes da troca. Isso faz uma requisição de rede que pode gerar cobrança conforme a política do provedor. O cliente pode ser reiniciado; se a abertura falhar, o AI Bridge tenta restaurar o modo anterior.'
          : 'O aplicativo pode ser reiniciado para aplicar a configuração original. Prossiga apenas se aceitar o encerramento e a reabertura do cliente.',
      })
      : { response: 0 }
    if (response.response !== 1) return { ok: false, canceled: true }
    const result = await ensureProviderBridgeHost().activateDesktopTarget(target as DesktopTargetId, mode) as { ok?: unknown; error?: unknown; message?: unknown }
    if (result?.ok !== true) {
      return { ok: false, error: typeof result?.error === 'string' ? result.error : 'Não foi possível ativar o modo do aplicativo.' }
    }
    return { ok: true, message: typeof result.message === 'string' ? result.message : undefined }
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

function getDz23RecoverySession(projectId: string, workspaceRoot: string): Dz23MissionRuntimeSession {
  let session = dz23RecoverySessions.get(projectId)
  if (!session) {
    session = new Dz23MissionRuntimeSession({projectId,
      stateDir: dz23ProjectStateDir(join(app.getPath('userData'), 'dz23-runtime'), projectId),
      runtimeRoot: app.isPackaged ? join(process.resourcesPath, 'dz23-runtime') : resolve(__dirname, '../dz23-runtime'),
      workspaceRoots: [workspaceRoot]})
    dz23RecoverySessions.set(projectId, session)
  }
  return session
}

const acpRecoveryInitialization = new SingleFlight<Dz23MissionRuntimeSession>()
const acpRecoveryRoots = new Map<string,string>()
async function getDz23AcpRecoverySession(projectId: string, workspaceRoot: string, missionId: string): Promise<Dz23MissionRuntimeSession> {
  const key = `${projectId}\0${missionId}`
  const existingRoot=acpRecoveryRoots.get(key)
  if(existingRoot!==undefined&&existingRoot!==workspaceRoot) throw new Error('A missão ACP está vinculada a outro workspace.')
  acpRecoveryRoots.set(key,workspaceRoot)
  return acpRecoveryInitialization.run(key, async () => {
  try {
  let session = dz23AcpRecoverySessions.get(key)
  if (session) return session
  const binding = await dz23AcpMissionBindings.get(projectId, missionId)
  if (!binding) throw new Error('A missão ACP não possui vínculo persistido de perfis; recuperação automática recusada')
  if(binding.routing_mode==='adaptive') {
    const digest=acpRoutingMetadataDigest([binding.executor_profile_id,binding.reviewer_profile_id,
      ...(binding.executor_escalation_profile_id?[binding.executor_escalation_profile_id]:[])],await dz23AcpRoutingMetadata.list())
    if(!binding.routing_metadata_sha256||digest!==binding.routing_metadata_sha256) {
      throw new Error('Os metadados da rota ACP mudaram ou não possuem vínculo verificável; recuperação automática recusada.')
    }
  }
  const [executorProfile, reviewerProfile, escalationProfile] = await Promise.all([
    dz23AcpProfileCatalog.resolve(binding.executor_profile_id), dz23AcpProfileCatalog.resolve(binding.reviewer_profile_id),
    ...(binding.executor_escalation_profile_id ? [dz23AcpProfileCatalog.resolve(binding.executor_escalation_profile_id)] : [Promise.resolve(undefined)]),
  ])
  if (executorProfile.id === reviewerProfile.id || escalationProfile?.id === executorProfile.id || escalationProfile?.id === reviewerProfile.id) {
    throw new Error('Os perfis persistidos de executor, fallback e revisor não são distintos')
  }
  const executeNode = binding.executor_escalation_profile_id ? [executorProfile.id,binding.executor_escalation_profile_id] : executorProfile.id
  session = new Dz23MissionRuntimeSession({projectId,
    stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),projectId),
    runtimeRoot:dz23RuntimeRoot,workspaceRoots:[workspaceRoot],
    localMissionControlMissionId:missionId,
    acpMission:{projectId,profiles:[executorProfile,...(escalationProfile ? [escalationProfile] : []),reviewerProfile],
      taskProfiles:{execute:executeNode,review:reviewerProfile.id},
      ...(binding.routing_decision_sha256 ? {routeDecisionSha256:binding.routing_decision_sha256} : {})}})
  dz23AcpRecoverySessions.set(key,session)
  return session
  } catch(error) {
    acpRecoveryRoots.delete(key)
    throw error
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
const liveConversationHistory = new LiveConversationHistoryReader((requestId, id) => {
  if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Desktop unavailable')
  mainWindow.webContents.send('conversation-history:read-live', requestId, id)
})
const conversationHistory = createDesktopConversationHistoryConsent(
  () => mainWindow,
  id => liveConversationHistory.read(id),
)

bindConversationHistoryIpc(ipcMain, {
  window: () => mainWindow,
  trusted: isTrustedSender,
  revoke: () => conversationHistory.revokeAll(),
  reader: liveConversationHistory,
})
const dz23HealthCheckSession=createDz23HealthCheckSession(createDz23HealthCheckReceiptStore(join(app.getPath('userData'),'dz23-runtime','health-check-receipts')))
const dz23McpDesktopTarget=createDz23McpDesktopTarget({
  getState:async targetId=>{
    const inventory=await ensureProviderBridgeHost().desktopTargets() as {ok?:unknown;targets?:unknown}
    if (inventory?.ok!==true||!Array.isArray(inventory.targets)) throw new Error('Desktop target inventory is unavailable.')
    const target=inventory.targets.find(item=>item&&typeof item==='object'&&!Array.isArray(item)&&(item as Record<string,unknown>).id===targetId) as Record<string,unknown>|undefined
    if (!target||typeof target.connected!=='boolean'||(target.installed!==undefined&&typeof target.installed!=='boolean')) throw new Error('Desktop target state is invalid.')
    return {installed:typeof target.installed==='boolean'?target.installed:null,connected:target.connected}
  },
  connect:targetId=>ensureProviderBridgeHost().connectDesktopTarget(targetId),
  disconnect:targetId=>ensureProviderBridgeHost().disconnectDesktopTarget(targetId),
  confirm:async(action:DesktopTargetAction,targetId:DesktopTargetId)=>{
    if (!mainWindow) return false
    const name=targetId==='claude_code'?'Claude Code':targetId==='claude_desktop'?'Claude Desktop':'Codex Desktop'
    const connecting=action==='connect'
    const response=await dialog.showMessageBox(mainWindow,{
      type:'warning',buttons:['Cancelar',connecting?'Conectar':'Restaurar'],defaultId:0,cancelId:0,
      title:connecting?`Conectar ${name} ao gateway local`:`Restaurar configuração do ${name}`,
      message:connecting?`O Parallax vai alterar a configuração do ${name} para usar o gateway local.`:`O Parallax vai restaurar a cópia de segurança da configuração do ${name}.`,
      detail:connecting?'A alteração é feita no perfil local. O serviço cria uma cópia de segurança e permite restaurá-la ao desconectar. Prossiga apenas se quiser compartilhar com o aplicativo os provedores configurados no gateway.':'As alterações feitas nessa configuração depois da conexão podem ser substituídas pela cópia de segurança.',
    })
    return response.response===1
  },
})
const dz23McpProviderOAuth=createDz23McpProviderOAuth({
  pendingByProvider:pendingProviderOAuth,
  getProvider:async name=>{
    const state=await ensureProviderBridgeHost().call('state')
    if (!state || typeof state!=='object' || Array.isArray(state) || !Array.isArray((state as Record<string,unknown>).providers)) return null
    const provider=((state as Record<string,unknown>).providers as unknown[]).find(item=>item && typeof item==='object' && !Array.isArray(item) && (item as Record<string,unknown>).name===name)
    return provider && typeof provider==='object'&&!Array.isArray(provider)?provider as {auth_type?:unknown;auth?:unknown}:null
  },
  beginOAuth:name=>ensureProviderBridgeHost().beginOAuth(name),
  cancelOAuth:state=>ensureProviderBridgeHost().cancelOAuth(state),
  validateAuthorizationUrl:validateProviderAuthorizeUrl,
  openExternal:url=>shell.openExternal(url),
  confirm:async(action,providerName)=>{
    showParallaxWindow()
    if (!mainWindow || mainWindow.isDestroyed()) return false
    const isBegin=action==='begin'
    const result=await dialog.showMessageBox(mainWindow,{type:'warning',title:isBegin?'Login OAuth solicitado via MCP':'Cancelamento OAuth solicitado via MCP',
      message:isBegin?`Abrir login OAuth para ${providerName}?`:`Cancelar o login OAuth pendente de ${providerName}?`,
      detail:isBegin?'O Parallax abrirá o domínio oficial do provedor no navegador. A autorização e os tokens permanecem no fluxo local protegido do Parallax.':'O Parallax cancelará somente o fluxo iniciado pelo mesmo pedido MCP. Nenhuma credencial será exibida ao cliente MCP.',
      buttons:['Não autorizar','Confirmar'],defaultId:0,cancelId:0,noLink:true})
    return result.response===1
  },
})
let parallaxTray: Tray | null = null
let parallaxDesktopSettings = { close_to_tray: false, start_with_windows: false }
let appIsQuitting = false
const launchedAtLogin = process.argv.includes('--autostart')

function showParallaxWindow() {
  if (!mainWindow) createWindow()
  if (mainWindow?.isMinimized()) mainWindow.restore()
  mainWindow?.show()
  mainWindow?.focus()
}

function syncParallaxTray() {
  const shouldExist = parallaxDesktopSettings.close_to_tray || parallaxDesktopSettings.start_with_windows
  if (shouldExist && !parallaxTray) {
    const iconPath = app.isPackaged
      ? join(process.resourcesPath, 'parallax-tray.png')
      : join(app.getAppPath(), 'build/icon.png')
    const icon = nativeImage.createFromPath(iconPath)
    if (icon.isEmpty()) {
      console.error('Parallax system-tray icon could not be loaded.')
      return
    }
    parallaxTray = new Tray(icon.resize({ width: 16, height: 16 }))
    parallaxTray.setToolTip('Parallax')
    parallaxTray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir Parallax', click: showParallaxWindow },
      { type: 'separator' },
      { label: 'Sair do Parallax', click: () => app.quit() },
    ]))
    parallaxTray.on('click', showParallaxWindow)
    parallaxTray.on('double-click', showParallaxWindow)
  } else if (!shouldExist && parallaxTray) {
    parallaxTray.destroy()
    parallaxTray = null
  }
}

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
  // A reload or navigation invalidates grants and pending confirmations.
  bindConversationHistoryNavigation(win.webContents, () => { conversationHistory.revokeAll(); liveConversationHistory.cancel() })

  win.once('ready-to-show', () => {
    const shouldStartHidden = launchedAtLogin && parallaxTray !== null
    if (!process.env.PARALLAX_CAPTURE && !process.env.PARALLAX_HIDDEN && !shouldStartHidden) win.show()
  })

  win.on('close', (event) => {
    if (parallaxDesktopSettings.close_to_tray && !appIsQuitting) {
      syncParallaxTray()
    }
    if (parallaxDesktopSettings.close_to_tray && parallaxTray && !appIsQuitting) {
      event.preventDefault()
      win.hide()
    }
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
    conversationHistory.revokeAll()
    liveConversationHistory.cancel()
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
      label: 'Privacidade',
      submenu: [{ label: 'Revogar todo acesso MCP ao histórico', click: () => {
        conversationHistory.revokeAll()
        if (mainWindow && !mainWindow.isDestroyed()) void dialog.showMessageBox(mainWindow, {
          type: 'info', message: 'Acesso MCP ao histórico revogado.',
        })
      } }],
    },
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
    showParallaxWindow()
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('io.github.houchen181.parallax')
    try {
      dz23McpRuntimeBridge = await startDz23McpRuntimeBridge({
        dataDir:localDataDir(),
        history: {
          requestAccess: async (id, signal) => {
            showParallaxWindow()
            return conversationHistory.requestAccess(id, signal)
          },
          read: (token, id) => conversationHistory.read(token, id),
          revoke: token => conversationHistory.revoke(token),
        },
        listProjects:() => dz23ProjectRegistry.list(),
        initializeProject:async (input,control) => {
          control.signal.throwIfAborted()
          const project=await dz23ProjectRegistry.resolve(input.project_id)
          const selected=agentRuntimeWorkspace
          const host=agentRuntimeHost
          if (!selected || !host) throw new Error('Select this registered project in the Parallax desktop app before initializing its memory.')
          if (agentRuntimeBusy) throw new Error('Another runtime operation is in progress.')
          agentRuntimeBusy=true
          try {
            control.signal.throwIfAborted()
            const initialized=await initializeAuthorizedProject(input,{registeredProjectId:project.project_id,registeredWorkspace:project.path,
              selectedProjectId:selected.projectId,selectedWorkspace:selected.path},fields=>{
              control.signal.throwIfAborted()
              return host.initializeProject(AGENT_RUNTIME_GRANT,fields)
            })
            if (initialized?.ok===false) throw new Error('The runtime rejected project initialization.')
            return {project_id:project.project_id,status:'initialized'}
          } finally { agentRuntimeBusy=false }
        },
        listCliInventory:async () => cliDiscoverySummary(process.env, cliAgents.cachedSnapshot()),
        listAcpProfiles:() => dz23AcpProfileCatalog.list(),
        providerInventory:() => ensureProviderBridgeHost().call('state'),
        analyzeFindings:async (input,control) => {
          control.signal.throwIfAborted()
          return ensureProviderBridgeHost().call('review_analyze',input.findings)
        },
        synthesizeReviews:async (input,control) => {
          control.signal.throwIfAborted()
          return ensureProviderBridgeHost().call('review_synthesize',input.opinions)
        },
        listDesktopTargets:() => ensureProviderBridgeHost().desktopTargets(),
        changeDesktopTarget:(input,control)=>dz23McpDesktopTarget.execute(input,{signal:control.signal}),
        resultsPolicy:() => ensureProviderBridgeHost().call('results_status'),
        saveStoredResult:async (input,control) => {
          showParallaxWindow()
          return saveConsentedProviderResult(input.request_id,[input.job_id,input.agent,input.content],control.signal,{
            getTrustedWindow:()=>mainWindow,
            confirm:async (window,id)=>(await dialog.showMessageBox(window,{type:'question',title:'Guardar resultado local via MCP',
              message:`Guardar resultado da tarefa ${id}?`,detail:'O conteúdo será armazenado localmente conforme a política de resultados.',
              buttons:['Cancelar','Guardar resultado'],defaultId:0,cancelId:0,noLink:true})).response===1,
            save:(...values)=>ensureProviderBridgeHost().call('results_save',...values),
          })
        },
        deleteStoredResult:async (input,control) => {
          showParallaxWindow()
          return deleteConsentedProviderResult(input,control.signal,{getTrustedWindow:()=>mainWindow,
            confirm:async (window,id)=>(await dialog.showMessageBox(window,{type:'warning',title:'Excluir resultado local via MCP',
              message:`Excluir definitivamente o resultado ${id}?`,detail:'Esta exclusão local não pode ser desfeita.',
              buttons:['Cancelar','Excluir resultado'],defaultId:0,cancelId:0,noLink:true})).response===1,
            deleteResult:id=>ensureProviderBridgeHost().call('results_delete',id)})
        },
        listStoredResults:async (input,control) => {
          control.signal.throwIfAborted()
          showParallaxWindow()
          const window=mainWindow
          if (!window || window.isDestroyed()) throw new Error('A trusted Parallax window is required')
          const choice=await dialog.showMessageBox(window,{type:'question',title:'Listar resultados locais via MCP',
            message:'Permitir que o cliente MCP consulte os metadados dos resultados locais?',
            detail:'A lista inclui identificadores, agentes e tamanhos. O conteúdo exige autorização separada.',
            buttons:['Cancelar','Permitir listagem'],defaultId:0,cancelId:0,noLink:true})
          control.signal.throwIfAborted()
          if (choice.response!==1) return {request_id:input.request_id,status:'cancelled'}
          if (mainWindow!==window || window.isDestroyed()) throw new Error('A trusted Parallax window is required')
          const result=publicStoredResultList(await ensureProviderBridgeHost().call('results_status'))
          control.signal.throwIfAborted()
          return {request_id:input.request_id,status:'listed',...result}
        },
        exportStoredResult:async (input,control) => {
          showParallaxWindow()
          return exportConsentedProviderResult(input,control.signal,{
            getTrustedWindow:()=>mainWindow,
            confirm:async (window,id)=>(await dialog.showMessageBox(window,{type:'warning',title:'Exportar resultado via MCP',
              message:`Enviar resultado local ${id} ao cliente MCP?`,detail:'O conteúdo será redigido novamente antes do envio.',
              buttons:['Cancelar','Enviar conteúdo'],defaultId:0,cancelId:0,noLink:true})).response===1,
            exportResult:id=>ensureProviderBridgeHost().call('results_export',id),
          })
        },
        readStoredResult:async (input,control) => {
          control.signal.throwIfAborted()
          showParallaxWindow()
          return readConsentedProviderResult(input,control.signal,{
            getTrustedWindow:()=>mainWindow,
            confirm:async (window,id)=>(await dialog.showMessageBox(window,{type:'question',title:'Consultar resultado local via MCP',
              message:`Permitir leitura do resultado ${id} pelo cliente MCP?`,
              detail:'O conteúdo armazenado será entregue ao cliente conectado.',buttons:['Cancelar','Permitir leitura'],defaultId:0,cancelId:0,noLink:true})).response===1,
            read:id=>ensureProviderBridgeHost().call('results_read',id),
          })
        },
        setResultsPolicy:async (input,control) => {
          control.signal.throwIfAborted()
          showParallaxWindow()
          if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required')
          const choice=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Alterar armazenamento AI Bridge via MCP',
            message:input.enabled?'Ativar armazenamento local de resultados?':'Desativar armazenamento local de resultados?',
            detail:'Resultados podem conter informações privadas. Ativar permite guardar apenas com consentimento por tarefa.',
            buttons:['Cancelar','Confirmar'],defaultId:0,cancelId:0,noLink:true})
          control.signal.throwIfAborted()
          if (choice.response!==1) return {request_id:input.request_id,status:'cancelled'}
          const result=await ensureProviderBridgeHost().call('results_set_enabled',input.enabled)
          if (!result || typeof result!=='object' || (result as Record<string,unknown>).ok!==true
              || (result as Record<string,unknown>).enabled!==input.enabled) throw new Error('Results policy update failed')
          return {request_id:input.request_id,status:'updated',enabled:input.enabled}
        },
        routingStatus:() => ensureProviderBridgeHost().call('routing_status'),
        setRoutingPolicy:async (input,control) => {
          control.signal.throwIfAborted()
          showParallaxWindow()
          if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required')
          const choice=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Alterar roteamento AI Bridge via MCP',
            message:input.allow_fallback?`Habilitar fallback com até ${input.max_attempts} tentativas?`:'Desabilitar fallback entre provedores?',
            detail:'Quando habilitado, uma falha transitória pode enviar o mesmo contexto a outro provedor configurado. A alteração será salva localmente.',
            buttons:['Cancelar','Confirmar'],defaultId:0,cancelId:0,noLink:true})
          control.signal.throwIfAborted()
          if (choice.response!==1) return {request_id:input.request_id,status:'cancelled'}
          const result=await ensureProviderBridgeHost().call('routing_set',input.allow_fallback,input.max_attempts)
          if (!result || typeof result!=='object' || (result as Record<string,unknown>).ok!==true) throw new Error('Routing policy update failed')
          return {request_id:input.request_id,status:'updated',policy:(result as Record<string,unknown>).policy}
        },
        providerCatalog:() => ensureProviderBridgeHost().call('catalog'),
        providerGatewayStatus:() => ensureProviderBridgeHost().call('get_metrics'),
        healthCheck:async (input,control) => dz23HealthCheckSession(input,async disclosure=>{
          control.signal.throwIfAborted()
          if (!mainWindow||mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required for health check consent')
          const choice=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Verificação coletiva faturável',message:disclosure.message,
            detail:disclosure.detail,buttons:['Cancelar','Autorizar lote'],defaultId:0,cancelId:0,noLink:true})
          control.signal.throwIfAborted()
          return choice.response===1
        },async (request,signal,budgetUsd)=>{
          const gateway=await startProviderGatewayForModel({keys,chatgpt,oauth,providerId:request.providerId,model:request.model,
            baseURL:request.baseURL,authSource:request.authSource,timeoutMs:request.timeoutMs})
          try {
            const verified=await verifyParallaxModel({stateDir:join(app.getPath('userData'),'dz23-runtime','system'),
              providerId:request.providerId,model:request.model,gateway,
              prices:{providerId:request.providerId,model:request.model,inputPricePerMillionUsd:request.inputPricePerMillionUsd,
                outputPricePerMillionUsd:request.outputPricePerMillionUsd,dailyLimitUsd:budgetUsd ?? 0.10},
              timeoutMs:request.timeoutMs,maxOutputTokens:request.maxOutputTokens,signal})
            return {provider:verified.provider,model:verified.model,verified_at:verified.verifiedAt,latency_ms:verified.latencyMs,
              estimated_cost_usd:verified.estimatedCostUsd,expected_reply:verified.expectedReply}
          } finally { await gateway.close() }
        },control.signal),
        verifyModel:async (input,control) => {
          const result=await runDz23McpModelVerification(input,async disclosure=>{
            control.signal.throwIfAborted()
            if (!mainWindow||mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required for model verification consent')
            const choice=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Verificação faturável de modelo',message:disclosure.message,
              detail:disclosure.detail,buttons:['Cancelar','Autorizar chamada única'],defaultId:0,cancelId:0,noLink:true})
            control.signal.throwIfAborted()
            return choice.response===1
          },async (request,signal)=>{
            control.signal.throwIfAborted()
            const gateway=await startProviderGatewayForModel({keys,chatgpt,oauth,providerId:request.providerId,model:request.model,
              baseURL:request.baseURL,authSource:request.authSource,timeoutMs:request.timeoutMs})
            try {
              const verified=await verifyParallaxModel({stateDir:join(app.getPath('userData'),'dz23-runtime','system'),
                providerId:request.providerId,model:request.model,gateway,
                prices:{providerId:request.providerId,model:request.model,inputPricePerMillionUsd:request.inputPricePerMillionUsd,
                  outputPricePerMillionUsd:request.outputPricePerMillionUsd,dailyLimitUsd:0.10},
                timeoutMs:request.timeoutMs,maxOutputTokens:request.maxOutputTokens,signal})
              return {inference_verified:true,provider:verified.provider,model:verified.model,verified_at:verified.verifiedAt,
                latency_ms:verified.latencyMs,estimated_cost_usd:verified.estimatedCostUsd,expected_reply:verified.expectedReply}
            } finally { await gateway.close() }
          },control.signal)
          return result.status==='cancelled'?{status:'cancelled'}:{status:'verified',...result.result}
        },
        beginProviderOAuth:(input,control)=>dz23McpProviderOAuth.begin(input,{signal:control.signal}),
        cancelProviderOAuth:(input,control)=>dz23McpProviderOAuth.cancel(input,{signal:control.signal}),
        executeConsentedBillableTool:async (input,control) => {
          control.signal.throwIfAborted()
          const host=agentRuntimeHost
          const selected=agentRuntimeWorkspace
          if(!host||!selected||!mainWindow||mainWindow.isDestroyed()||agentRuntimeBusy) throw new Error('A trusted Parallax window and an idle selected project are required for a billable agent dispatch.')
          if((input.tool!=='delegate'&&input.tool!=='consensus'&&input.tool!=='swarm_run')||!input.arguments||typeof input.arguments!=='object'||Array.isArray(input.arguments)) throw new Error('Invalid billable agent dispatch.')
          const project=await dz23ProjectRegistry.resolve(selected.projectId)
          const selectedPath=await realpath(selected.path)
          const samePath=process.platform==='win32'
            ? resolve(project.path).toLocaleLowerCase('en-US')===resolve(selectedPath).toLocaleLowerCase('en-US')
            : resolve(project.path)===resolve(selectedPath)
          if(!samePath) throw new Error('The selected project does not match the registered Parallax workspace.')
          const args={...input.arguments}
          if(args.project_id!==undefined&&args.project_id!==selected.projectId) throw new Error('The request project does not match the selected Parallax project.')
          if(args.workspace!==undefined) {
            if(typeof args.workspace!=='string') throw new Error('The requested workspace must be the selected Parallax project root.')
            const requestedWorkspace=await realpath(args.workspace)
            const workspaceRelative=relative(selectedPath,requestedWorkspace)
            if(workspaceRelative==='..'||workspaceRelative.startsWith(`..${sep}`)||isAbsolute(workspaceRelative)) throw new Error('The requested agent workspace escapes the selected Parallax project root.')
          }
          args.project_id=selected.projectId
          if(args.context!==undefined&&args.workspace===undefined) args.workspace=selected.path
          agentRuntimeBusy=true
          try {
            control.signal.throwIfAborted()
            const result=await host.executeConsentedBillableTool({request_id:input.request_id,tool:input.tool,arguments:args},AGENT_RUNTIME_BILLABLE_GRANT,async disclosure=>{
              control.signal.throwIfAborted()
              const rawIntent=typeof args.prompt==='string'?args.prompt:typeof args.goal==='string'?args.goal:''
              const intent=[...rawIntent].filter(character=>{const codePoint=character.codePointAt(0)??0;return codePoint>=0x20&&codePoint!==0x7f}).join('').replace(/\s+/g,' ').trim().slice(0,240)
              const consent=await dialog.showMessageBox(mainWindow!,{type:'warning',title:'Autorizar execução faturável de subagente',
                message:`O Parallax solicita uma chamada de ${disclosure.tool} para o projeto selecionado.`,
                detail:`Projeto: ${project.name}\nTarefa: ${intent||'sem prompt textual'}\nTeto de custo estimado: US$ 0,10 por chamada e no total diário/projeto/missão, sujeito a limite menor já configurado. Preço desconhecido ou estimativa acima do teto será bloqueado. O valor final cobrado pelo provedor pode divergir da estimativa e depende da conta conectada.`,
                buttons:['Cancelar','Autorizar esta chamada'],defaultId:0,cancelId:0,noLink:true})
              return consent.response===1
            },control.signal)
            control.signal.throwIfAborted()
            return result
          } finally { agentRuntimeBusy=false }
        },
        inspectProject:async projectId => {
          const project=await dz23ProjectRegistry.resolve(projectId)
          const selected=agentRuntimeWorkspace
          if (!selected || await realpath(selected.path)!==await realpath(project.path)) {
            throw new Error('Selecione o workspace na janela Parallax antes de autorizar a leitura via MCP.')
          }
          return inspectDz23Project(project)
        },
        inspectWorkspace:async input => {
          const project=await dz23ProjectRegistry.resolve(input.project_id)
          const selected=agentRuntimeWorkspace
          const host=agentRuntimeHost
          if (!selected || !host) throw new Error('Selecione o workspace na janela Parallax antes de autorizar leitura via MCP.')
          const selectedPath=await realpath(selected.path)
          const samePath=process.platform==='win32'
            ? resolve(project.path).toLocaleLowerCase('en-US')===resolve(selectedPath).toLocaleLowerCase('en-US')
            : resolve(project.path)===resolve(selectedPath)
          if (!samePath) throw new Error('O projeto da chamada MCP não corresponde ao workspace selecionado no Parallax.')
          if (agentRuntimeBusy) throw new Error('Outra operação do runtime está em andamento.')
          if (!host.listTools().some((tool:{name:string})=>tool.name===input.tool)) throw new Error('A ferramenta de leitura não está autorizada para o workspace.')
          agentRuntimeBusy=true
          try {
            const result=await host.executeTool(input.tool,{...input.arguments,workspace:project.path},AGENT_RUNTIME_GRANT)
            if (result?.ok===false) throw new Error('O runtime recusou a ferramenta de leitura do workspace.')
            return result?.value
          } finally { agentRuntimeBusy=false }
        },
        listMissions:async input => {
          const project = await dz23ProjectRegistry.resolve(input.project_id)
          return listParallaxMissions({stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
            projectId:project.project_id,limit:input.limit,cursor:input.cursor})
        },
        missionStatus:async input => {
          const project = await dz23ProjectRegistry.resolve(input.project_id)
          return getParallaxMissionStatus({stateDir:dz23ProjectStateDir(join(app.getPath('userData'),'dz23-runtime'),project.project_id),
            projectId:project.project_id,missionId:input.mission_id})
        },
        startOriginalMission:(input,control) => startOriginalMissionFromMcp(input.request,input.policy,control.signal),
        startProviderMission:(input,control) => startDz23ProviderMissionFromMcp(input.request,input.request_id,control.signal),
        startAcpMission:(request,control) => startDz23AcpMission(request,
          request && typeof request==='object' && !Array.isArray(request) && typeof (request as Record<string,unknown>).request_id==='string'
            ? (request as Record<string,unknown>).request_id as string : undefined,control.signal),
        inspectAgentRuntimeTool:async (input,control) => {
          control.signal.throwIfAborted()
          if(input.tool==='patch_validate_status'||input.tool==='patch_validate_cancel') {
            const selected=agentRuntimeWorkspace
            const jobId=input.arguments.job_id
            const projectId=input.arguments.project_id
            if(!selected||typeof jobId!=='string'||typeof projectId!=='string'||projectId!==selected.projectId) throw new Error('Patch validation job is not available for the selected project.')
            const job=input.tool==='patch_validate_cancel'?await patchValidationJobs.cancel(projectId,jobId):patchValidationJobs.get(projectId,jobId)
            if(!job) throw new Error('Patch validation job was not found; local job state is not durable across app restarts.')
            return job
          }
          if (input.tool==='mission_pause'||input.tool==='mission_resume'||input.tool==='mission_cancel') {
            const jobId=input.arguments.job_id
            const leaseToken=input.arguments.lease_token
            const owned=typeof jobId==='string'?await resolveSelectedDz23MissionJob(jobId):undefined
            if (owned) {
              return controlOwnedMissionJob({tool:input.tool,jobId:jobId as string,...(typeof leaseToken==='string'?{leaseToken:leaseToken as string}:{})},{
                owner:{projectId:owned.project.project_id,projectName:owned.project.name,missionId:owned.missionId},signal:control.signal,
                isCurrent:async()=>{
                  const current=await resolveSelectedDz23MissionJob(jobId as string)
                  return current?.project.project_id===owned.project.project_id && current.missionId===owned.missionId
                },
                confirm:async action=>{
                  if (!mainWindow||mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required to control this mission job.')
                  const isPause=action==='pause'
                  const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:isPause?'Pausar missão':'Cancelar missão',
                    message:isPause?'Autorizar o pedido de pausa?':'Autorizar o cancelamento da missão?',
                    detail:`Projeto autorizado: ${owned.project.name}\nMissão: ${owned.missionId}\nJob: ${jobId}${isPause?'\nA pausa será aplicada quando o runtime alcançar o ponto seguro.':'\nChamadas já enviadas ao provedor podem continuar gerando custos.'}`,
                    buttons:['Manter sem alteração',isPause?'Pausar missão':'Cancelar missão'],defaultId:0,cancelId:0,noLink:true})
                  return consent.response===1
                },
                pause:()=>pauseDz23Mission(owned.project.project_id,owned.missionId),
                cancel:()=>cancelDz23Mission(owned.project.project_id,owned.missionId),
                resume:()=>resumeDz23Mission(owned.project.project_id,owned.missionId,mainWindow,control.signal),
              })
            }
          }
          const host=agentRuntimeHost
          if(input.tool==='patch_validate_approve') {
            const selected=agentRuntimeWorkspace
            if(!host||!selected||!mainWindow||mainWindow.isDestroyed()||agentRuntimeBusy
                ||!host.listTools().some((tool:{name:string})=>tool.name==='patch_validate_approve')) {
              throw new Error('Patch validation approval is unavailable. Select an authorized project and enable the sandbox with an allowlisted command first.')
            }
            const patch=input.arguments.patch
            const command=input.arguments.command
            const preparedMissionId=input.arguments.cli_mission_id
            const preparedPatchSha256=input.arguments.cli_patch_sha256
            const timeout=input.arguments.timeout_ms===undefined?host.sandboxConfiguredTimeout():Number(input.arguments.timeout_ms)
            if(typeof patch!=='string'||patch.length>1_000_000||typeof command!=='string'||command.length<1||command.length>500
                ||/[\0\r\n]/.test(command)||!Number.isInteger(timeout)||Number(timeout)<5000||Number(timeout)>1800000
                ||((preparedMissionId===undefined)!==(preparedPatchSha256===undefined))
                ||(preparedMissionId!==undefined&&(typeof preparedMissionId!=='string'||!/^cli-patch-[A-Za-z0-9-]{8,64}$/.test(preparedMissionId)
                  ||typeof preparedPatchSha256!=='string'||!/^[a-f0-9]{64}$/.test(preparedPatchSha256)))) {
              throw new Error('Invalid patch validation approval request.')
            }
            const timeoutMs=Number(timeout)
            if(!host.sandboxCommandAllowed(command,timeoutMs)) {
              throw new Error('The sandbox is disabled, the command is not allowlisted, or the timeout exceeds the configured sandbox limit.')
            }
            agentRuntimeBusy=true
            try {
              const patchDigest=createHash('sha256').update(patch,'utf8').digest('hex')
              const patchPreview=JSON.stringify(patch.slice(0,6000))
              const approvedProjectId=selected.projectId
              const approvedWorkspacePath=selected.path
              const approvalWindow=mainWindow
              const confirmOwner=async()=>{
                const consent=await dialog.showMessageBox(approvalWindow,{type:'warning',title:'Autorizar validação de patch em sandbox',
                message:'Autorizar este patch e comando exatos para validação temporária?',
                detail:`Projeto: ${selected.displayName}\nWorkspace autorizado: ${selected.path}\nComando: ${command}\nTimeout: ${timeoutMs} ms\nSHA-256 do patch: ${patchDigest}\n\nPrévia escapada como string JSON reversível (máximo 6000 caracteres da origem):\n${patchPreview}${patch.length>6000?'\n… diff truncado nesta prévia; o hash acima vincula a aprovação ao conteúdo completo.':''}\n\nA validação usa uma cópia temporária. O sandbox precisa estar habilitado e o comando precisa constar na lista permitida.`,
                buttons:['Negar aprovação','Autorizar uma vez'],defaultId:0,cancelId:0,noLink:true})
                control.signal.throwIfAborted()
                return consent.response===1
              }
              const issueApproval=async(expectedBaseHead?:string)=>{
                const executorIdentity=host.identityForGrant(AGENT_SANDBOX_EXECUTE_GRANT)
                return host.executeTool('patch_validate_approve',{workspace:selected.path,patch,command,timeout_ms:timeoutMs,
                  executor_identity:executorIdentity,...(expectedBaseHead?{expected_base_head:expectedBaseHead}:{})},AGENT_SANDBOX_APPROVE_GRANT)
              }
              if(typeof preparedMissionId==='string'&&typeof preparedPatchSha256==='string') {
                const approval=await approvePreparedCliPatch(cliPatchPreparations,{projectId:selected.projectId,workspacePath:selected.path,
                  missionId:preparedMissionId,patchSha256:preparedPatchSha256,patch},{
                  signal:control.signal,
                  isWorkspaceCurrent:()=>agentRuntimeWorkspace?.projectId===approvedProjectId&&agentRuntimeWorkspace?.path===approvedWorkspacePath,
                  readCurrentHead:async workspacePath=> (await readCliPatchBaseSnapshot(workspacePath,patch)).head,
                  confirm:confirmOwner,
                  issue:issueApproval,
                })
                if(approval.status==='owner_declined') return approval
                const issued=approval.value
                if(issued?.ok===false) throw new Error('The runtime rejected patch validation approval.')
                return issued?.value
              }
              if(!await confirmOwner()) return {status:'owner_declined'}
              if(agentRuntimeWorkspace?.projectId!==approvedProjectId||agentRuntimeWorkspace?.path!==approvedWorkspacePath) {
                throw new Error('The selected project changed while approval was open; no sandbox approval was issued.')
              }
              const issued=await issueApproval()
              if(issued?.ok===false) throw new Error('The runtime rejected patch validation approval.')
              return issued?.value
            } finally { agentRuntimeBusy=false }
          }
          if(input.tool==='patch_validate') {
            const selected=agentRuntimeWorkspace
            if(!host||!selected||agentRuntimeBusy||!host.listTools().some((tool:{name:string})=>tool.name==='patch_validate')) {
              throw new Error('Patch validation is unavailable. Select an authorized project and enable the sandbox first.')
            }
            const {patch,command,approval_token:approvalToken}=input.arguments
            const timeout=input.arguments.timeout_ms===undefined?host.sandboxConfiguredTimeout():Number(input.arguments.timeout_ms)
            if(typeof patch!=='string'||patch.length>1_000_000||typeof command!=='string'||command.length<1||command.length>500
                ||/[\0\r\n]/.test(command)||typeof approvalToken!=='string'||approvalToken.length<32||approvalToken.length>128
                ||!Number.isInteger(timeout)||Number(timeout)<5000||Number(timeout)>1800000||!host.sandboxCommandAllowed(command,Number(timeout))) {
              throw new Error('Patch validation request is invalid or exceeds the configured sandbox policy.')
            }
            const timeoutMs=Number(timeout)
            agentRuntimeBusy=true
            try {
              const job=patchValidationJobs.start(selected.projectId,async signal=>{
                try {
                  const result=await host.executeTool('patch_validate',{workspace:selected.path,patch,command,timeout_ms:timeoutMs,approval_token:approvalToken},
                    AGENT_SANDBOX_EXECUTE_GRANT,signal)
                  if(result?.ok===false) throw new Error(`Runtime tool error: ${sanitizeExternal(result.error?.message??result.error?.code??'patch validation failed',1000)}`)
                  const value=result?.value
                  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('Patch validation returned an invalid result.')
                  return value as Record<string,unknown>
                } finally { agentRuntimeBusy=false }
              })
              return {...job,note:'The local sandbox continues until it finishes or its configured timeout; inspect or cancel it with the patch validation job tools.'}
            } catch(error) {
              agentRuntimeBusy=false
              throw error
            }
          }
          const runtimeTool=input.tool==='mission_staged_proposal_read'?'mission_staged_proposals':input.tool
          const isMissionTaskRedrive=input.tool==='mission_task_reconciliation_redrive'||input.tool==='mission_task_dlq_redrive'
          if (!host || agentRuntimeBusy || !['list_models','cost_estimate','routing_explain','mission_status_job','handoff_export','playbook_get','account_status','discover_models','mission_pause','mission_resume','mission_cancel','mission_claim','mission_release','mission_staged_proposals','mission_staged_proposals_discard','mission_staged_proposal_read','cli_mission_review_start','cli_mission_patch_start','cli_mission_patch_audit_start','cli_mission_patch_read','budget_reservations_list','budget_system_reservations_list','budget_system_reconcile','budget_system_reconcile_decide','mission_task_reconciliation_preview','mission_task_reconciliation_open','mission_task_reconciliation_decide','mission_task_reconciliation_redrive','mission_task_dlq_redrive_preview','mission_task_dlq_redrive','memory_erase_preview','memory_erase_confirm','memory_checkpoint'].includes(input.tool)
              || (!isMissionTaskRedrive&&input.tool!=='mission_resume'&&(!AGENT_RUNTIME_TOOLS.includes(runtimeTool)||!host.listTools().some((tool:{name:string})=>tool.name===runtimeTool)))
              || (isMissionTaskRedrive&&typeof host.executeConsentedMissionTaskRedrive!=='function')
              || (input.tool==='mission_resume'&&typeof host.executeConsentedMissionResume!=='function')) {
            throw new Error('The selected local runtime tool is unavailable or not authorized.')
          }
          if((input.tool as string)==='cli_mission_review_start'||(input.tool as string)==='cli_mission_patch_start'||(input.tool as string)==='cli_mission_patch_audit_start') {
            const patchMode=(input.tool as string)==='cli_mission_patch_start'
            const auditMode=(input.tool as string)==='cli_mission_patch_audit_start'
            const selected=agentRuntimeWorkspace
            const projectId=input.arguments.project_id
            const missionId=input.arguments.mission_id
            const cliId=input.arguments.cli_id
            const prompt=input.arguments.prompt
            if(!selected||!mainWindow||mainWindow.isDestroyed()||!host.hasCliExecutorInjection()
                ||projectId!==selected.projectId||typeof missionId!=='string'||typeof cliId!=='string'||typeof prompt!=='string'
                ||!host.listTools().some((tool:{name:string})=>tool.name===(auditMode?'cli_mission_review_start':input.tool))) {
              throw new Error('The selected project or trusted CLI mission executor is unavailable.')
            }
            agentRuntimeBusy=true
            try {
              const options={host,cliAgents,workspace:selected,grantId:AGENT_RUNTIME_GRANT,
                confirm:async (disclosure:Parameters<Parameters<typeof runConsentedCliMissionReview>[0]['confirm']>[0])=>{
                  control.signal.throwIfAborted()
                  const choice=await dialog.showMessageBox(mainWindow!,{type:'warning',title:patchMode?'Autorizar proposta de patch por CLI':'Autorizar revisão independente por CLI',
                    message:patchMode?`Enviar a tarefa e as evidências selecionadas para ${disclosure.cliName} gerar uma proposta de diff?`:`Enviar o texto desta revisão para ${disclosure.cliName}?`,
                    detail:`Projeto: ${disclosure.projectName}\nMissão: ${disclosure.missionId}\nCLI local: ${disclosure.cliName} (${disclosure.cliId})${disclosure.version?` ${disclosure.version}`:''}\nTexto enviado: ${disclosure.promptChars} caracteres\nSHA-256 do texto completo: ${disclosure.promptSha256}${disclosure.evidenceFiles.length?`\n\nArquivos selecionados (${disclosure.evidenceFiles.length}):\n${disclosure.evidenceFiles.map(file=>`- ${file.path} — ${file.chars} caracteres — SHA-256 ${file.sha256}`).join('\n')}`:''}\n\nO texto e somente os arquivos explicitamente listados serão enviados à CLI. O Parallax não fornece caminho de workspace nem ferramentas de escrita. Na execução, a CLI retorna uma proposta textual de diff; ela precisa passar pela validação em sandbox e por aprovação separada antes de qualquer integração. O processo CLI ainda executa com as permissões normais do usuário do sistema operacional. A CLI usa a própria sessão local, que pode consumir cota ou gerar cobrança conforme a conta/CLI. Nenhum fallback para API/OAuth será feito.`,
                    buttons:['Cancelar','Enviar uma vez'],defaultId:0,cancelId:0,noLink:true})
                  control.signal.throwIfAborted()
                  return choice.response===1
                },
                isWorkspaceCurrent:()=>agentRuntimeWorkspace?.projectId===selected.projectId&&agentRuntimeWorkspace?.path===selected.path}
              const request={...input.arguments,project_id:selected.projectId}
              const result=await (auditMode?runConsentedCliPatchAudit({...options,request:request as CliPatchAuditRequest})
                :patchMode?runConsentedCliMissionPatch({...options,request:request as CliPatchStartRequest})
                :runConsentedCliMissionReview({...options,request:request as CliPatchStartRequest}))
              if(!result.ok) throw new Error(`The runtime rejected CLI mission: ${sanitizeExternal(result.error.message,1000)}`)
              return result.value
            } finally {agentRuntimeBusy=false}
          }
          if((input.tool as string)==='cli_mission_patch_read') {
            const selected=agentRuntimeWorkspace
            const missionId=input.arguments.mission_id
            if(!selected||typeof missionId!=='string'||!host.listTools().some((tool:{name:string})=>tool.name==='cli_mission_patch_read')) throw new Error('The selected project or CLI patch reader is unavailable.')
            agentRuntimeBusy=true
            try {
              const result=await host.executeTool('cli_mission_patch_read',{project_id:selected.projectId,mission_id:missionId,task_id:'cli-patch'},AGENT_RUNTIME_GRANT)
              if(result?.ok===false) throw new Error(`The runtime rejected CLI patch read: ${sanitizeExternal(result.error?.message,1000)}`)
              return result?.value
            } finally {agentRuntimeBusy=false}
          }
          agentRuntimeBusy=true
          try {
            control.signal.throwIfAborted()
            if(input.tool==='mission_staged_proposals'||input.tool==='mission_staged_proposal_read'||input.tool==='mission_staged_proposals_discard') {
              const selected=agentRuntimeWorkspace
              const missionId=input.arguments.mission_id
              if(!selected||!mainWindow||mainWindow.isDestroyed()||typeof missionId!=='string') throw new Error('A selected project and trusted Parallax window are required for staged proposals.')
              const raw=await host.executeTool('mission_staged_proposals',{project_id:selected.projectId,mission_id:missionId},AGENT_RUNTIME_GRANT)
              if(raw?.ok===false) throw new Error('The selected runtime could not read staged mission proposals.')
              if(input.tool==='mission_staged_proposals') return projectStagedProposalManifest(raw?.value,selected.projectId,missionId)
              if(input.tool==='mission_staged_proposal_read') {
                return readStagedProposalPart(raw?.value,selected.projectId,missionId,{task_id:String(input.arguments.task_id),path:String(input.arguments.path),part:input.arguments.part as 'base'|'proposal'})
              }
              const manifest=projectStagedProposalManifest(raw?.value,selected.projectId,missionId)
              if(manifest.proposal_digest!==input.arguments.expected_digest) throw new Error('Staged proposals changed; read the current proposal manifest before requesting discard.')
              const fileCount=manifest.proposals.reduce((total,proposal)=>total+proposal.changes.length,0)
              if(fileCount===0) throw new Error('There are no staged proposals to discard.')
              const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Descartar propostas staged de missão',
                message:'Autorizar a remoção das propostas staged desta missão?',
                detail:`Projeto selecionado: ${selected.displayName}\nMissão: ${missionId}\nArquivos staged: ${fileCount}\nDigest: ${manifest.proposal_digest}\nSomente os dados staged da memória serão removidos. Nenhum arquivo do workspace será alterado. O runtime exige que todas as tarefas estejam em estado terminal.`,
                buttons:['Manter propostas','Descartar propostas'],defaultId:0,cancelId:0,noLink:true})
              control.signal.throwIfAborted()
              if(consent.response!==1) return {discarded:false,status:'owner_declined'}
              const discarded=await host.executeTool('mission_staged_proposals_discard',{project_id:selected.projectId,mission_id:missionId,expected_digest:manifest.proposal_digest},AGENT_RUNTIME_GRANT)
              if(discarded?.ok===false) throw new Error('The selected runtime rejected staged proposal discard.')
              return discarded.value
            }
            if(input.tool==='mission_cancel'||input.tool==='mission_pause'||input.tool==='mission_resume') {
              const jobId=input.arguments.job_id
              const selected=agentRuntimeWorkspace
              if(typeof jobId!=='string'||!selected||!mainWindow||mainWindow.isDestroyed()) throw new Error('A selected project and trusted Parallax window are required to control a runtime job.')
              const isCurrent=captureRuntimeConsentScope(()=>({host:agentRuntimeHost,workspace:agentRuntimeWorkspace,window:mainWindow}))
              const isPause=input.tool==='mission_pause'
              const isResume=input.tool==='mission_resume'
              const action=isPause?'pausa':isResume?'retomada':'cancelamento'
              const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:`Solicitação de ${action} de tarefa via MCP`,
                message:`Autorizar a ${action} desta tarefa?`,detail:`Projeto selecionado: ${selected.displayName}\nJob: ${jobId}${isPause?'\nA solicitação entra em vigor no ponto seguro do runtime.':isResume?'\nA retomada cria um novo job e pode iniciar várias chamadas faturáveis ao provedor. Esta integração não verificou um custo máximo finito para o job; os limites e reservas configurados no runtime continuam aplicáveis. A chamada fica vinculada somente ao projeto atualmente selecionado.':'\nChamadas já enviadas ao provedor podem continuar gerando custos.'}`,
                buttons:['Manter tarefa sem alteração',isPause?'Pausar tarefa':isResume?'Retomar tarefa':'Cancelar tarefa'],defaultId:0,cancelId:0,noLink:true})
              control.signal.throwIfAborted()
              if(!isCurrent()) throw new Error('The selected workspace or runtime changed during consent.')
              if(consent.response!==1) return isPause?{job_id:jobId,status:'owner_declined',pause_requested:false}:{job_id:jobId,status:'owner_declined'}
              if(isResume) {
                const leaseToken=input.arguments.lease_token
                const resumed=await host.executeConsentedMissionResume({job_id:jobId,...(typeof leaseToken==='string'?{lease_token:leaseToken}:{})},AGENT_RUNTIME_GRANT)
                if(resumed?.ok===false) throw new Error('The selected runtime could not resume this mission job.')
                return resumed?.value
              }
            }
            if(input.tool==='memory_erase_confirm') {
              const selected=agentRuntimeWorkspace
              if(!selected||!mainWindow||mainWindow.isDestroyed()) throw new Error('A selected project and trusted Parallax window are required to confirm memory erasure.')
              const missionId=typeof input.arguments.mission_id==='string'?input.arguments.mission_id:undefined
              const previewResult=await host.executeTool('memory_erase_preview',{project_id:selected.projectId,...(missionId?{mission_id:missionId}:{})},AGENT_MEMORY_ERASE_PREVIEW_GRANT)
              if(previewResult?.ok!==true||!previewResult.value||typeof previewResult.value!=='object') throw new Error('Could not verify the current memory-erasure scope.')
              const preview=previewResult.value as Record<string,unknown>
              if(preview.blocked===true) return {status:'blocked',blocked:true,scope:preview.scope,missions_checked:preview.missions_checked,
                live_leases:preview.live_leases,active_jobs:preview.active_jobs,orphaned_active_state:preview.orphaned_active_state,
                automatic_backups:preview.automatic_backups,external_manual_backups:'NOT_VERIFIED'}
              const clean=(value:unknown)=>String(value??'unknown').replace(/[\r\n\0]/g,' ').slice(0,240)
              const scope=missionId?`mission ${missionId}`:'entire project memory'
              const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Confirm Parallax memory erasure',
                message:`Erase ${scope} for “${clean(selected.displayName)}”?`,
                detail:`Missions checked: ${clean(preview.missions_checked)}\nActive jobs: ${clean(preview.active_jobs)}\nLive leases: ${clean(preview.live_leases)}\nOrphaned active state: ${preview.orphaned_active_state===true?'yes':'no'}\nAutomatic backups: ${clean(preview.automatic_backups)}\nExternal manual backups: NOT_VERIFIED\nWorkspace files are not changed. The runtime will recheck active work before erasing.`,
                buttons:['Cancel','Erase memory'],defaultId:0,cancelId:0,noLink:true})
              control.signal.throwIfAborted()
              if(consent.response!==1) return {status:'cancelled'}
              const erased=await host.executeTool('memory_erase_confirm',{project_id:selected.projectId,challenge:String(input.arguments.challenge),
                ...(missionId?{mission_id:missionId}:{})},AGENT_MEMORY_ERASE_CONFIRM_GRANT)
              if(erased?.ok===false) throw new Error('The runtime rejected memory erasure or found active work.')
              return erased?.value
            }
            if(isMissionTaskRedrive) {
              const selected=agentRuntimeWorkspace
              if(!selected||!mainWindow||mainWindow.isDestroyed()) throw new Error('A selected project and trusted Parallax window are required to authorize task redrive.')
              const args:Record<string,unknown>={...(input.arguments as Record<string,unknown>),project_id:selected.projectId}
              const missionId=String(args.mission_id??'')
              const taskId=String(args.task_id??'')
              const attemptId=String(args.task_attempt_id??'')
              const actionId=String(args.action_id??'')
              const detail=`Project: ${selected.displayName}\nMission: ${missionId}\nTask: ${taskId}\nPrevious attempt: ${attemptId}\nAction: ${actionId}\nPlan digest: ${String(args.plan_hash??'')}\nCall/task digest: ${String(args.expected_call_set_digest??args.expected_task_digest??'')}\nEvidence: ${String(args.evidence_kind??'')} / ${String(args.evidence_digest??'')}\n\nThis authorizes a fresh fenced task generation. It never replays the previous provider attempt. The runtime will enforce fresh budget admission, but provider calls may incur charges; no finite total-cost ceiling was verified for this task graph.`
              const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Authorize billable mission task redrive',
                message:'Start a new task generation? Provider calls may incur charges.',detail,
                buttons:['Do not start','Authorize redrive'],defaultId:0,cancelId:0,noLink:true})
              control.signal.throwIfAborted()
              if(consent.response!==1) return {status:'owner_declined',mission_id:missionId,task_id:taskId}
              const result=await host.executeConsentedMissionTaskRedrive(input.tool as 'mission_task_reconciliation_redrive'|'mission_task_dlq_redrive',args,AGENT_MISSION_TASK_REDRIVE_GRANT)
              if(result?.ok===false) throw new Error('The runtime rejected the mission task redrive or its safety checks.')
              return result?.value
            }
            if(input.tool==='budget_system_reconcile'||input.tool==='budget_system_reconcile_decide'
                ||input.tool==='mission_task_reconciliation_open'||input.tool==='mission_task_reconciliation_decide') {
              if(!mainWindow||mainWindow.isDestroyed()) throw new Error('A trusted Parallax window is required to authorize system-budget reconciliation.')
              const args=input.arguments
              const isDecision=input.tool==='budget_system_reconcile_decide'||input.tool==='mission_task_reconciliation_decide'
              const isMissionReconciliation=input.tool==='mission_task_reconciliation_open'||input.tool==='mission_task_reconciliation_decide'
              const decision=String(args.decision??'unresolved')
              const usage=args.usage&&typeof args.usage==='object'?args.usage as Record<string,unknown>:undefined
              const detail=isMissionReconciliation
                ? `Project: ${agentRuntimeWorkspace?.displayName??'selected project'}\nMission: ${String(args.mission_id)}\nTask: ${String(args.task_id)}\nAttempt: ${String(args.task_attempt_id)}\nGeneration: ${String(args.task_generation)}\nAction: ${String(args.action_id)}${isDecision?`\nResolves: ${String(args.resolves_action_id)}\nDecision: ${decision}\nOpen digest: ${String(args.expected_open_digest)}`:''}\nCall-set digest: ${String(args.expected_call_set_digest)}\nEvidence: ${String(args.evidence_kind)} / ${String(args.evidence_digest)}\n${isDecision?'This releases only the matching submitted reservation and leaves the DAG task uncertain. No provider call is started.':'This records an unresolved review only; task and reservation states do not change.'}`
                : isDecision
                ? `Attempt: ${String(args.attempt_id)}\nProvider call: ${String(args.provider_call_id)}\nReservation: ${String(args.reservation_id)}\nOpening review: ${String(args.resolves_action_id)}\nCurrent event digest: ${String(args.expected_event_digest)}\nOpening digest: ${String(args.expected_open_digest)}\nDecision: ${decision}${usage?`\nReported usage: ${JSON.stringify(usage)}`:''}\nEvidence: ${String(args.evidence_kind)} / ${String(args.evidence_digest)}\nThis updates local accounting and may release the reservation. It will not retry the provider call.`
                : `Attempt: ${String(args.attempt_id)}\nProvider call: ${String(args.provider_call_id)}\nReservation: ${String(args.reservation_id)}\nCurrent event digest: ${String(args.expected_event_digest)}\nEvidence: ${String(args.evidence_kind)} / ${String(args.evidence_digest)}\nThis records an unresolved review only. The reservation remains active and no provider call will be retried.`
              const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:isMissionReconciliation?(isDecision?'Aprovar reconciliação da tarefa':'Registrar revisão pendente da tarefa'):(isDecision?'Aprovar reconciliação do orçamento do sistema':'Registrar revisão pendente do orçamento do sistema'),
                message:isDecision?'Autorizar esta decisão de contabilização?':'Autorizar o registro de revisão pendente?',detail,
                buttons:['Não registrar','Autorizar'],defaultId:0,cancelId:0,noLink:true})
              control.signal.throwIfAborted()
              if(consent.response!==1) return {status:'owner_declined',decision:input.tool}
            }
            if(input.tool==='mission_list'&&!agentRuntimeWorkspace) throw new Error('Select an authorized runtime workspace before listing missions.')
            const argumentsForRuntime=input.tool==='mission_list'||input.tool==='mission_claim'||input.tool==='mission_release'||input.tool==='budget_reservations_list'
              ? {...input.arguments,project_id:agentRuntimeWorkspace?.projectId}
              : input.tool==='mission_task_reconciliation_preview'||input.tool==='mission_task_reconciliation_open'||input.tool==='mission_task_reconciliation_decide'||input.tool==='mission_task_dlq_redrive_preview'||input.tool==='memory_erase_preview'||input.tool==='memory_checkpoint'
                ? {...input.arguments,project_id:agentRuntimeWorkspace?.projectId}
              : input.arguments
            const grantId=input.tool==='mission_task_reconciliation_open'?AGENT_MISSION_RECONCILE_OPEN_GRANT
              :input.tool==='mission_task_reconciliation_decide'?AGENT_MISSION_RECONCILE_DECIDE_GRANT
              :input.tool==='memory_erase_preview'?AGENT_MEMORY_ERASE_PREVIEW_GRANT
              :input.tool==='budget_system_reservations_list'?AGENT_SYSTEM_INVENTORY_GRANT
              :input.tool==='budget_system_reconcile'?AGENT_SYSTEM_RECONCILE_OPEN_GRANT
                :input.tool==='budget_system_reconcile_decide'?AGENT_SYSTEM_RECONCILE_DECIDE_GRANT:AGENT_RUNTIME_GRANT
            const result=await host.executeTool(input.tool,argumentsForRuntime,grantId,control.signal)
            if (result?.ok===false) throw new Error('The local runtime rejected the inspection request.')
            return result?.value
          } finally { agentRuntimeBusy=false }
        },
        pauseMission:async (input,control) => {
          control.signal.throwIfAborted()
          const project=await dz23ProjectRegistry.resolve(input.project_id)
          if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A janela confiável não está disponível para autorizar a pausa')
          const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Pausar missão solicitada via MCP',
            message:'Autorizar pedido de pausa?',detail:`Projeto: ${project.name}\nMissão: ${input.mission_id}\nA pausa entra em vigor conforme o runtime encerrar a iteração atual.`,
            buttons:['Manter execução','Pausar missão'],defaultId:0,cancelId:0,noLink:true})
          control.signal.throwIfAborted()
          return consent.response===1?pauseDz23Mission(input.project_id,input.mission_id):{status:'cancelled'}
        },
        resumeMission:(input,control) => {
          if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A janela confiável não está disponível para autorizar a retomada')
          return resumeDz23Mission(input.project_id,input.mission_id,mainWindow,control.signal)
        },
        cancelMission:async (input,control) => {
          control.signal.throwIfAborted()
          const project=await dz23ProjectRegistry.resolve(input.project_id)
          if (!mainWindow || mainWindow.isDestroyed()) throw new Error('A janela confiável não está disponível para autorizar o cancelamento')
          const consent=await dialog.showMessageBox(mainWindow,{type:'warning',title:'Cancelar missão solicitada via MCP',
            message:'Autorizar pedido de cancelamento?',detail:`Projeto: ${project.name}\nMissão: ${input.mission_id}\nO agente será interrompido; chamadas já enviadas podem continuar gerando custos. Propostas staged não serão aplicadas automaticamente.`,
            buttons:['Manter execução','Cancelar missão'],defaultId:0,cancelId:0,noLink:true})
          control.signal.throwIfAborted()
          return consent.response===1?cancelDz23Mission(input.project_id,input.mission_id):{status:'cancelled'}
        },
      })
    } catch {
      console.error('Parallax MCP desktop runtime bridge could not be started; mission tools remain unavailable.')
    }
    agentRuntimeHost = createAgentRuntimeHost({ userData: app.getPath('userData') })
    await agentRuntimeHost.init()
    keys = new KeyStore(join(app.getPath('userData'), 'api-keys.json'), seal, unseal)
    await keys.load()
    chatgpt = createChatGPTAuth()
    await chatgpt.load()
    oauth = createOAuthConnections()
    await oauth.load()
    try {
      const desktopSettings = await ensureProviderBridgeHost().call('get_settings') as { settings?: Record<string, boolean> }
      parallaxDesktopSettings = {
        close_to_tray: desktopSettings.settings?.close_to_tray === true,
        start_with_windows: desktopSettings.settings?.start_with_windows === true || launchedAtLogin,
      }
      syncParallaxTray()
    } catch {
      // Startup must remain usable even when the optional Bridge sidecar is unavailable.
    }
    registerIpc()
    buildMenu()
    createWindow()
    app.on('activate', showParallaxWindow)
  })

  app.on('window-all-closed', () => {
    claudeCode.cancelAll()
    cliAgents.cancelAll()
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    conversationHistory.revokeAll()
    appIsQuitting = true
    parallaxTray?.destroy()
    parallaxTray = null
    void dz23McpRuntimeBridge?.close().catch(() => console.error('Parallax MCP runtime bridge shutdown was not confirmed.'))
    dz23McpRuntimeBridge = undefined
    void agentRuntimeHost?.shutdown()
    agentRuntimeHost = null
    agentRuntimeWorkspace = null
    void providerBridgeHost?.shutdown()
    providerBridgeHost = null
  })
}
