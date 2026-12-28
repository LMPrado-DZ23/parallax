import { providerResultSaveFields, providerResultSaveInput } from '../shared/provider-result-save'
import { jobSnapshotV1, snapshotV1Schema } from './job-snapshot-v1'
import { registerDz23Prompts } from './dz23-prompts'
import { registerDz23Resources } from './dz23-resources'
// The Parallax MCP server: lets Claude, Codex and other MCP hosts ask several
// models at once or run a group discussion between them, with the user's own
// API keys. It reuses the desktop app's provider adapters and prompt builders.
import { randomUUID } from 'node:crypto'
import { buildPortableContextHandoff, CONTEXT_HANDOFF_MAX_BYTES, CONTEXT_HANDOFF_MAX_DIFF_BYTES, HANDOFF_CONTEXT_ONLY, inspectPortableContextHandoff, serializePortableContextHandoff } from '../main/context-handoff'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult, ServerNotification, ServerRequest } from '@modelcontextprotocol/sdk/types.js'
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js'
import { z } from 'zod'
import { localDataDir, openInBrowser } from '../server/system'
import { formatAsk, formatGroup } from './format'
import { AskJob, GroupJob, JobStore, type AnyJob, type GroupMember } from './jobs'
import { startKeyPage, type KeyPage } from './keypage'
import { envValue, Registry, type ProviderState, type ResolvedModel } from './providers'
import { createParallaxRuntimeBridge, type ParallaxRuntimeBridge } from './runtime-bridge'
import { reviewAnalysisInput, reviewSynthesisInput } from '../shared/review-synthesis'
import { originalMissionDispatchPolicySchema } from '../shared/original-mission-policy'
import { analyzeOriginalMissionStart, originalMissionStartSchema } from './mission-start-analysis'

export interface ParallaxServerOptions {
  env?: NodeJS.ProcessEnv
  /** Where keys are kept; defaults to the local web version's folder. */
  dataDir?: string
  openUrl?: (url: string) => Promise<void>
  fetch?: typeof fetch
  /** How long a tool call waits for a job; overrides PARALLAX_WAIT_SECONDS. */
  waitMs?: number
  /** Test seam for the local authenticated Electron runtime bridge. */
  runtimeBridge?: ParallaxRuntimeBridge
}

export interface ParallaxServer {
  server: McpServer
  registry: Registry
  close(): Promise<void>
}

const providerMissionNodeSchema = z.object({
  id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  title:z.string().min(1).max(200).optional(),
  role:z.enum(['worker','architect','backend','frontend','security','qa','devops','reviewer']).optional(),
  prompt:z.string().min(1).max(32_000),
  task_type:z.enum(['general','code','review','design','security','testing','ops','summary']).optional(),
  executor:z.literal('delegate').optional(),
  target:z.string().min(1).max(320),
  output_schema:z.unknown().optional(),
  depends_on:z.array(z.string().max(64)).max(30).optional(),
  max_attempts:z.number().int().min(1).max(3).optional(),
}).strict()

const dz23MissionDagNodeSchema=z.object({
  id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),title:z.string().min(1).max(200).optional(),
  role:z.enum(['worker','architect','backend','frontend','security','qa','devops','reviewer']).optional(),
  prompt:z.string().min(1).max(32_000),depends_on:z.array(z.string().max(64)).max(30).optional(),
  task_type:z.enum(['general','code','review','design','security','testing','ops','summary']).optional(),
  max_attempts:z.number().int().min(1).max(3).optional(),
}).strict()

const providerMissionTargetSchema = z.object({
  providerId:z.enum(['openai','anthropic','gemini','gemini_vertex','openrouter','groq','deepseek','mistral','xai','together']),
  model:z.string().min(1).max(256),
  baseURL:z.string().min(1).max(1024),
  authSource:z.enum(['key','oauth']),
  inputPricePerMillionUsd:z.number().finite().gt(0).max(1_000_000),
  outputPricePerMillionUsd:z.number().finite().gt(0).max(1_000_000),
  complexityByTaskType:z.object({
    code:z.array(z.number().int().min(1).max(4)).min(1).max(4).optional(),
    review:z.array(z.number().int().min(1).max(4)).min(1).max(4).optional(),
  }).strict().optional(),
}).strict()

const providerMissionRequestSchema = z.object({
  project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),
  goal:z.string().min(1).max(8000),
  acceptance_criteria:z.array(z.string().min(1).max(2000)).max(32).optional(),
  plan:z.object({nodes:z.array(providerMissionNodeSchema).min(2).max(30)}).strict(),
  targets:z.array(providerMissionTargetSchema).min(2).max(7),
  dailyLimitUsd:z.number().finite().gt(0).max(0.10),
  callLimitUsd:z.number().finite().gt(0).max(0.10),
  maxCalls:z.number().int().min(1).max(100),
  routingMode:z.enum(['manual','adaptive']).optional(),
}).strict()

type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>

const INSTRUCTIONS = `Parallax asks other AI models (Claude, GPT, Gemini, OpenRouter, local models and more) with the user's own API keys.
- ask_models sends one prompt to several models in parallel: second opinions, comparisons, cross-checking.
- group_discussion lets models take turns replying to each other: debates, critiques, brainstorming.
- Models are named provider:model, e.g. "anthropic:claude-opus-5-5". list_models shows what is set up.
- The other models see only the prompt you send, not this conversation, so include the context they need.
- Long jobs return what has finished plus a job_id; call get_results to collect the rest.
- Report each model's answer faithfully and never invent a reply for a model that failed.
- If no provider is set up, call configure_keys. Never ask the user to paste an API key into the chat.
- list_projects, mission_list and mission_status read projects already registered in the Parallax desktop app and omit staged source contents.
- cli_inventory reports local executable discovery only; a discovered binary is not an executor unless an independently verified task adapter is explicitly reported.
- acp_profiles lists opaque profile IDs and versions without local image or executable paths.
- mission_start_provider requests a provider-backed API/OAuth mission with a native Parallax consent dialog; it is separate from local ACP execution, and the runtime validates the full request before gateway startup.
- mission_start_acp can start a local, offline ACP executor plus an independent read-only reviewer, but only after the desktop app displays and receives the owner's explicit consent. It does not use API/OAuth provider credentials.
- mission_pause, mission_resume and mission_cancel apply to a mission controlled by the desktop runtime and require native confirmation there; resuming a provider-backed mission can incur provider charges.
- In Claude Code, Claude models can also run as parallax:panelist subagents on the user's Claude plan, with no API key (see the parallax skill).`

const CLAUDE_PLAN_HINT =
  "Claude models without an API key: in Claude Code, run them as parallax:panelist subagents (one per model, e.g. model opus or sonnet). They use the user's Claude plan. See the parallax skill."

function numberSetting(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const value = Number(envValue(env, name))
  return Number.isFinite(value) && value > 0 ? Math.min(max, Math.max(min, value)) : fallback
}

function text(content: string, isError = false): CallToolResult {
  return { content: [{ type: 'text', text: content }], ...(isError ? { isError: true } : {}) }
}

function readySummary(registry: Registry): string {
  const ready = registry.ready()
  const keyed = ready.filter((p) => !p.keyless).map((p) => p.id)
  const local = ready.filter((p) => p.keyless).map((p) => p.id)
  const localNote = local.length ? ` Without a key, if they're running: ${local.join(', ')}.` : ''
  return keyed.length
    ? `Set up: ${keyed.join(', ')}.${localNote} Call list_models for model ids.`
    : `No provider has an API key yet; call configure_keys so the user can add one.${localNote}`
}

function describeSource(state: ProviderState): string {
  if (state.keyless) return 'no key needed'
  if (!state.key) return ''
  if (state.key.source === 'plugin') return 'key from the plugin settings'
  if (state.key.source === 'saved') return 'key from the Parallax key page'
  return `key from the ${state.key.from} environment variable`
}

export function createParallaxServer(options: ParallaxServerOptions = {}): ParallaxServer {
  const env = options.env ?? process.env
  const dataDir = options.dataDir ?? localDataDir(env)
  const openUrl = options.openUrl ?? openInBrowser
  const registry = new Registry({ env, dataDir })
  registry.installTransport(options.fetch)
  const runtimeBridge = options.runtimeBridge ?? createParallaxRuntimeBridge(dataDir, options.fetch)
  const jobs = new JobStore()
  // How long one tool call waits before returning partial results. Codex and
  // Claude Desktop give a tool call about 60 seconds.
  const waitMs = options.waitMs ?? numberSetting(env, 'PARALLAX_WAIT_SECONDS', 45, 1, 3600) * 1000
  const maxChars = numberSetting(env, 'PARALLAX_MAX_RESULT_CHARS', 40_000, 2_000, 1_000_000)
  const defaultModels = (envValue(env, 'PARALLAX_DEFAULT_MODELS') ?? '').split(/[\s,]+/).filter(Boolean)
  let keyPage: KeyPage | undefined

  const server = new McpServer({ name: 'parallax', title: 'Parallax', version: __APP_VERSION__ }, { instructions: INSTRUCTIONS })
  registerDz23Prompts(server)
  registerDz23Resources(server, runtimeBridge)

  const historyId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
  const historyCapability = z.string().regex(/^[a-f0-9]{64}$/)
  server.registerTool('conversation_history_request', {
    description: 'Ask the Parallax desktop owner to authorize one specific conversation. A native dialog is required. The capability grants visible message text only and remains valid until revoked or desktop exit.',
    inputSchema: { conversation_id: historyId },
    annotations: { readOnlyHint: false, openWorldHint: false },
  }, async ({ conversation_id }, extra) => runtimeBridge.requestConversationHistory
    ? readRuntime(() => runtimeBridge.requestConversationHistory!(conversation_id, { signal: extra.signal }), extra.signal)
    : text('Desktop history consent is unavailable.', true))
  server.registerTool('conversation_history_read', {
    description: 'Read visible message text for the single conversation approved by the desktop owner. Requires its capability.',
    inputSchema: { conversation_id: historyId, capability: historyCapability },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ conversation_id, capability }, extra) => runtimeBridge.readConversationHistory
    ? readRuntime(() => runtimeBridge.readConversationHistory!(conversation_id, capability, { signal: extra.signal }), extra.signal)
    : text('Desktop history consent is unavailable.', true))
  server.registerTool('conversation_history_revoke', {
    description: 'Revoke one history capability. The desktop owner can revoke all grants from the Privacy menu.',
    inputSchema: { capability: historyCapability },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, async ({ capability }, extra) => runtimeBridge.revokeConversationHistory
    ? readRuntime(() => runtimeBridge.revokeConversationHistory!(capability, { signal: extra.signal }), extra.signal)
    : text('Desktop history consent is unavailable.', true))

  /** In Claude Code, points a Claude model that has no API key at the subagent route. */
  function withPlanHint(ref: string, error: string): string {
    const isClaude = /^(anthropic:|claude:|claude-)/i.test(ref.trim())
    const inClaudeCode = server.server.getClientVersion()?.name === 'claude-code'
    return isClaude && inClaudeCode && registry.get('anthropic')?.problem ? `${error} ${CLAUDE_PLAN_HINT}` : error
  }

  async function readRuntime(operation: () => Promise<unknown>,signal?:AbortSignal): Promise<CallToolResult> {
    try { return text(JSON.stringify(await operation())) }
    catch (error) {
      if(signal?.aborted) throw error
      return text('The Parallax desktop runtime is unavailable or rejected the request. Open the desktop app and verify the registered project, mission and required owner confirmation.', true)
    }
  }
  async function inspectWorkspace(input:{project_id:string;tool:'workspace_read'|'workspace_search'|'git_readonly';arguments:Record<string,unknown>}):Promise<unknown> {
    if (!runtimeBridge.inspectWorkspace) throw new Error('The Parallax desktop workspace bridge is unavailable.')
    return runtimeBridge.inspectWorkspace(input)
  }
  async function inspectAgentRuntimeTool(input:Parameters<NonNullable<ParallaxRuntimeBridge['inspectAgentRuntimeTool']>>[0],control?:{signal?:AbortSignal}):Promise<CallToolResult> {
    if (!runtimeBridge.inspectAgentRuntimeTool) return text('The selected Parallax desktop runtime does not expose this DZ23 tool.',true)
    return readRuntime(()=>runtimeBridge.inspectAgentRuntimeTool!(input,control),control?.signal)
  }
  async function dispatchConsentedRuntimeTool(tool:'delegate'|'consensus'|'swarm_run',arguments_:Record<string,unknown>,control?:{signal?:AbortSignal}):Promise<CallToolResult> {
    if(!runtimeBridge.executeConsentedBillableTool) return text('The selected Parallax desktop runtime does not expose consented agent dispatch.',true)
    const requestId=randomUUID()
    return readRuntime(()=>runtimeBridge.executeConsentedBillableTool!({request_id:requestId,tool,arguments:arguments_},control),control?.signal)
  }

  server.registerTool('patch_validate_approve', {
    title:'Approve one patch validation',
    description:'Requests a native confirmation in Parallax for a one-use sandbox approval bound to the exact patch, selected project, allowlisted command and timeout. The executor is a distinct scoped runtime identity. This tool does not execute the patch or call a model. Requires the local sandbox to be enabled.',
    inputSchema:{patch:z.string().max(1_000_000).describe('Exact unified diff to bind to the approval.'),
      command:z.string().min(1).max(500).describe('Exact command from the local DZ23_SANDBOX_COMMANDS allowlist.'),
      timeout_ms:z.number().int().min(5000).max(1800000).optional().describe('Requested timeout in milliseconds (default 300000).')},
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
  },async ({patch,command,timeout_ms},extra)=>inspectAgentRuntimeTool({tool:'patch_validate_approve',arguments:{patch,command,...(timeout_ms===undefined?{}:{timeout_ms})}},{signal:extra.signal}))

  server.registerTool('patch_validate', {
    title:'Run approved patch validation',
    description:'Consumes a one-use patch approval in the selected project and starts validation in the configured local sandbox. Returns a job_id immediately; poll patch_validate_status or request patch_validate_cancel. Cancellation is reported only after the runner confirms termination and cleanup. Process mode does not isolate network access; Docker mode uses --network none. The original workspace is not modified.',
    inputSchema:{patch:z.string().max(1_000_000),command:z.string().min(1).max(500),approval_token:z.string().min(32).max(128),
      timeout_ms:z.number().int().min(5000).max(1800000).optional()},
    annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:true},
  },async ({patch,command,approval_token,timeout_ms},extra)=>inspectAgentRuntimeTool({tool:'patch_validate',arguments:{patch,command,approval_token,...(timeout_ms===undefined?{}:{timeout_ms})}},{signal:extra.signal}))

  server.registerTool('patch_validate_status', {
    title:'Check patch validation job',
    description:'Returns current or terminal state for a local patch validation job. Job state is held in memory and does not survive a Parallax restart.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),job_id:z.string().regex(/^job-[0-9a-f-]{36}$/i)},
    annotations:{readOnlyHint:true,openWorldHint:false},
  },async input=>inspectAgentRuntimeTool({tool:'patch_validate_status',arguments:input}))

  server.registerTool('patch_validate_cancel', {
    title:'Cancel patch validation job',
    description:'Requests cancellation of the local sandbox process. A response is marked cancelled only when process/container termination and cleanup are confirmed; otherwise poll patch_validate_status for cancel_unconfirmed or the final state.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),job_id:z.string().regex(/^job-[0-9a-f-]{36}$/i)},
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
  },async (input,extra)=>inspectAgentRuntimeTool({tool:'patch_validate_cancel',arguments:input},{signal:extra.signal}))

  server.registerTool('list_projects', {
    title:'List authorized projects',
    description:'Lists projects already registered by the owner in the Parallax desktop app. Read-only; does not reveal filesystem paths.',
    inputSchema:{}, annotations:{readOnlyHint:true,openWorldHint:false},
  }, async () => readRuntime(() => runtimeBridge.listProjects()))

  server.registerTool('project_init', {
    title:'Initialize memory for an authorized project',
    description:'Initializes DZ23 project memory for a project already selected in the Parallax desktop app. Optional workspace metadata must identify that exact selected workspace; callers cannot expand filesystem authority. Cancellation before the local write prevents dispatch; cancellation after the write starts cannot undo the idempotent metadata write.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),workspace:z.string().min(1).max(1024).optional(),repository:z.string().min(1).max(1024).optional(),branch:z.string().min(1).max(255).optional()},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  }, async ({project_id,workspace,repository,branch},extra) => runtimeBridge.initializeProject
    ? readRuntime(() => runtimeBridge.initializeProject!({project_id,...(workspace===undefined?{}:{workspace}),...(repository===undefined?{}:{repository}),...(branch===undefined?{}:{branch})},{signal:extra.signal}),extra.signal)
    : text('The Parallax desktop runtime does not expose project initialization.',true))

  server.registerTool('cli_inventory', {
    title:'Discover local CLI tools',
    description:'Reports known local CLI names and whether their executables were discovered. Discovery does not mean the CLI can execute project tasks; task adapters remain disabled until implemented and verified.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  }, async () => readRuntime(() => runtimeBridge.listCliInventory()))

  server.registerTool('acp_profiles', {
    title:'List registered local ACP profiles',
    description:'Lists opaque IDs and versions of locally verified ACP profiles. It does not expose executable paths, image references or credentials.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async () => readRuntime(() => runtimeBridge.listAcpProfiles()))

  server.registerTool('review_analyze', {
    title:'Analyze supplied review findings',
    description:'Locally deduplicates and summarizes supplied findings. File lines remain unchecked. No model is called.',
    inputSchema:reviewAnalysisInput.shape, annotations:{readOnlyHint:true,openWorldHint:false},
  },async (input,extra)=>runtimeBridge.analyzeFindings
    ?readRuntime(()=>runtimeBridge.analyzeFindings!(input,{signal:extra.signal}),extra.signal)
    :text('Review analysis unavailable.',true))

  server.registerTool('review_synthesize', {
    title:'Synthesize supplied independent reviews',
    description:'Locally combines supplied structured opinions and preserves disagreements and findings. Reviewer identity and file lines are not independently verified. No model is called and no merge is performed.',
    inputSchema:reviewSynthesisInput.shape, annotations:{readOnlyHint:true,openWorldHint:false},
  },async (input,extra)=>runtimeBridge.synthesizeReviews
    ?readRuntime(()=>runtimeBridge.synthesizeReviews!(input,{signal:extra.signal}),extra.signal)
    :text('Review synthesis unavailable.',true))

  server.registerTool('provider_inventory', {title:'Inspect local inference providers',
    description:'Lists AI Bridge provider names, supported protocol, model catalog and whether API, cookie or OAuth credentials are configured. This is local metadata only and never returns credentials, OAuth accounts or provider URLs.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async ()=>readRuntime(()=>runtimeBridge.providerInventory()))
  server.registerTool('provider_results_policy_get',{title:'Read AI Bridge result storage policy',
    description:'Reads local storage settings only. Does not return stored results or paths.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async()=>runtimeBridge.resultsPolicy?readRuntime(()=>runtimeBridge.resultsPolicy!()):text('Results policy unavailable.',true))
  server.registerTool('provider_results_list',{title:'Request stored result metadata',
    description:'Requests native owner confirmation to list up to 100 local result identifiers and metadata. Does not disclose result content.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async(_input,extra)=>runtimeBridge.listStoredResults
    ?readRuntime(()=>runtimeBridge.listStoredResults!({request_id:randomUUID()},{signal:extra.signal}),extra.signal)
    :text('Stored result list unavailable.',true))
  server.registerTool('provider_result_delete',{title:'Request deletion of a stored result',
    description:'Requests native owner confirmation to permanently delete one local result. Cancellation leaves storage unchanged.',
    inputSchema:{result_id:z.string().regex(/^[a-f0-9]{16}$/)},annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false},
  },async(input,extra)=>runtimeBridge.deleteStoredResult
    ?readRuntime(()=>runtimeBridge.deleteStoredResult!({...input,request_id:randomUUID()},{signal:extra.signal}),extra.signal)
    :text('Stored result deletion unavailable.',true))
  server.registerTool('provider_result_export',{title:'Request redacted local result export',
    description:'Requests native confirmation before returning re-redacted content to the MCP client. Does not write a file.',
    inputSchema:{result_id:z.string().regex(/^[a-f0-9]{16}$/)},annotations:{readOnlyHint:true,openWorldHint:false},
  },async(input,extra)=>runtimeBridge.exportStoredResult
    ?readRuntime(()=>runtimeBridge.exportStoredResult!({...input,request_id:randomUUID()},{signal:extra.signal}),extra.signal)
    :text('Stored result export unavailable.',true))
  server.registerTool('provider_result_read',{title:'Request access to a stored provider result',
    description:'Requests native owner confirmation before returning one locally stored result to the MCP client. Does not enable storage or export a file.',
    inputSchema:{result_id:z.string().regex(/^[a-f0-9]{16}$/)},annotations:{readOnlyHint:true,openWorldHint:false},
  },async(input,extra)=>runtimeBridge.readStoredResult
    ?readRuntime(()=>runtimeBridge.readStoredResult!({...input,request_id:randomUUID()},{signal:extra.signal}),extra.signal)
    :text('Stored result access unavailable.',true))
  server.registerTool('provider_result_save',{title:'Request local result storage',
    description:'Requests native owner confirmation to save a bounded result locally. Storage must already be enabled.',
    inputSchema:providerResultSaveFields.shape,annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async(input,extra)=>{
    if (!runtimeBridge.saveStoredResult) return text('Stored result saving unavailable.',true)
    const parsed=providerResultSaveInput.safeParse({...input,request_id:randomUUID()})
    if (!parsed.success) return text('Invalid result or content exceeds 256 KiB.',true)
    return readRuntime(()=>runtimeBridge.saveStoredResult!(parsed.data,{signal:extra.signal}),extra.signal)
  })
  server.registerTool('provider_results_policy_set',{title:'Request AI Bridge result storage policy change',
    description:'Requests native owner confirmation to enable or disable local result storage. Each result still requires separate consent.',
    inputSchema:{request_id:z.string().uuid(),enabled:z.boolean()},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async(input,extra)=>runtimeBridge.setResultsPolicy
    ?readRuntime(()=>runtimeBridge.setResultsPolicy!(input,{signal:extra.signal}),extra.signal)
    :text('Results policy unavailable.',true))
  server.registerTool('provider_routing_policy_get',{title:'Read AI Bridge routing policy',
    description:'Reads local fallback settings. No provider request is sent.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async()=>runtimeBridge.routingStatus?readRuntime(()=>runtimeBridge.routingStatus!()):text('Routing policy unavailable.',true))
  server.registerTool('provider_routing_policy_set',{title:'Request AI Bridge routing policy change',
    description:'Requests a local policy change after native owner confirmation. Fallback may send the same context to another configured provider. Disabled fallback requires one attempt. No inference is requested.',
    inputSchema:{request_id:z.string().uuid(),allow_fallback:z.boolean(),max_attempts:z.number().int().min(1).max(5)},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async(input,extra)=>runtimeBridge.setRoutingPolicy && (input.allow_fallback || input.max_attempts===1)
    ?readRuntime(()=>runtimeBridge.setRoutingPolicy!(input,{signal:extra.signal}),extra.signal)
    :text('Routing policy unavailable or invalid.',true))
  server.registerTool('provider_catalog', {title:'List local provider presets',
    description:'Lists local AI Bridge preset labels, auth mode, protocol and model suggestions. This catalogue does not prove provider availability, authentication or inference; provider URLs, descriptions, environment variable names and credentials are omitted.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async ()=>readRuntime(()=>runtimeBridge.providerCatalog()))
  server.registerTool('provider_gateway_status', {title:'Inspect local inference gateway status',
    description:'Returns local aggregate gateway running state, request/error counts, average latency and uptime. It does not return per-provider/model names, URLs, ports, prompts, logs or credentials and does not send provider requests.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async ()=>readRuntime(()=>runtimeBridge.providerGatewayStatus()))
  const healthTargetSchema=z.object({request_id:z.string().uuid(),target:z.string().regex(/^([a-z0-9][a-z0-9_-]{0,39}):([^\s,\0\r\n]{1,200})$/i),
    confirm_billable:z.literal(true),base_url:z.string().url().max(1024),auth_source:z.enum(['key','oauth']),
    input_price_per_million_usd:z.number().finite().gt(0).max(1_000_000),output_price_per_million_usd:z.number().finite().gt(0).max(1_000_000),
    timeout_ms:z.number().int().min(1000).max(60000).optional(),max_output_tokens:z.number().int().min(1).max(512).optional()}).strict()
  server.registerTool('health_check', {title:'Request a bounded collective model check (billable)',
    description:'Checks explicit targets after native owner consent. Optional selection chooses the lowest estimated cost from up to 50 supplied priced candidates, at most 7 within budget. Each target can incur charges. The budget is an estimate, not a provider invoice limit. No automatic retries.',
    inputSchema:{targets:z.array(healthTargetSchema).min(1).max(50),selection:z.object({mode:z.literal('lowest_estimated_cost'),max_targets:z.number().int().min(1).max(7)}).strict().optional(),confirm_billable:z.literal(true),estimated_budget_usd:z.number().finite().gt(0).max(0.10)},
    annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false}},
    async(input,extra)=>runtimeBridge.healthCheck
      ? readRuntime(()=>runtimeBridge.healthCheck!(input,{signal:extra.signal}),extra.signal)
      : text('Collective model verification is unavailable in this runtime.',true))
  server.registerTool('verify_model', {title:'Verify one explicitly selected model (billable)',
    description:'Sends exactly one small inference request to one explicit provider:model after native Parallax owner confirmation. Requires declared per-model input/output rates and an explicit API key or connected OAuth source. DZ23 applies its $0.10/day system budget using those rates; this is not a provider invoice cap. No automatic retry is performed. This tool can contact a provider and incur charges.',
    inputSchema:{request_id:z.string().uuid(),target:z.string().regex(/^([a-z0-9][a-z0-9_-]{0,39}):([^\s,\0\r\n]{1,200})$/i),confirm_billable:z.literal(true),
      base_url:z.string().url().max(1024),auth_source:z.enum(['key','oauth']),input_price_per_million_usd:z.number().finite().gt(0).max(1_000_000),
      output_price_per_million_usd:z.number().finite().gt(0).max(1_000_000),timeout_ms:z.number().int().min(1000).max(60000).optional(),
      max_output_tokens:z.number().int().min(1).max(512).optional()},annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false}},
    async(input,extra)=>runtimeBridge.verifyModel
      ? readRuntime(()=>runtimeBridge.verifyModel!(input,{signal:extra.signal}),extra.signal)
      : text('Single-model verification is unavailable in this runtime.',true))
  server.registerTool('desktop_targets', {title:'Inspect local inference destinations',
    description:'Lists detected Claude Code, Claude Desktop and Codex Desktop installation/profile and gateway connection state. Read-only local metadata; it does not change client configuration or expose paths, ports or credentials.',
    inputSchema:{},annotations:{readOnlyHint:true,openWorldHint:false},
  },async ()=>readRuntime(()=>runtimeBridge.listDesktopTargets()))
  server.registerTool('desktop_target_action', {title:'Request a desktop destination change',
    description:'Requests connecting or disconnecting one of Claude Code, Claude Desktop or Codex Desktop to the local gateway. Parallax shows a native owner confirmation before changing the local client profile; the sidecar keeps its backup/restore behavior. Reuse the same request_id when retrying within the current app session. No provider credentials are returned.',
    inputSchema:{request_id:z.string().uuid(),target_id:z.enum(['claude_code','claude_desktop','codex']),action:z.enum(['connect','disconnect'])},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async (input,extra)=>readRuntime(()=>runtimeBridge.changeDesktopTarget(input,{signal:extra.signal})))
  server.registerTool('provider_oauth_begin', {title:'Request an OAuth login',
    description:'Requests the existing local OAuth/PKCE login for a configured OAuth provider. Parallax displays a native owner confirmation before opening the official provider login in the browser. Credentials, authorization URL and OAuth state are never returned. Reuse the same request_id when retrying within the current Parallax desktop session; this in-memory idempotency does not survive an app restart. If status is already_pending and cancelable is false, another request owns that flow.',
    inputSchema:{request_id:z.string().uuid(),provider_name:z.string().min(1).max(100)},annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false},
  },async (input,extra)=>readRuntime(()=>runtimeBridge.beginProviderOAuth(input,{signal:extra.signal})))
  server.registerTool('provider_oauth_cancel', {title:'Request OAuth login cancellation',
    description:'Requests cancellation of the OAuth flow started by the same MCP request_id and provider. Parallax displays a native confirmation; requests that did not start the flow cannot cancel it.',
    inputSchema:{request_id:z.string().uuid(),provider_name:z.string().min(1).max(100)},annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async (input,extra)=>readRuntime(()=>runtimeBridge.cancelProviderOAuth(input,{signal:extra.signal})))

  const projectScope={project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/)}
  server.registerTool('project_inspect', {title:'Inspect authorized project Git state',
    description:'Returns structured Git branch, commit and change counts for the workspace selected in Parallax desktop. Read-only. Local paths are omitted.',
    inputSchema:projectScope, annotations:{readOnlyHint:true,openWorldHint:false},
  },async ({project_id})=>readRuntime(async ()=>{
    if (!runtimeBridge.inspectProject) throw new Error('The Parallax desktop project inspection bridge is unavailable.')
    return runtimeBridge.inspectProject(project_id)
  }))
  server.registerTool('workspace_read', {title:'Read an authorized project file',
    description:'Reads a bounded file or directory in a project registered and explicitly selected in Parallax desktop. Protected paths are denied. Returns project-relative paths only.',
    inputSchema:{...projectScope,path:z.string().max(4096).optional()},annotations:{readOnlyHint:true,openWorldHint:false},
  },async ({project_id,path})=>readRuntime(()=>inspectWorkspace({project_id,tool:'workspace_read',arguments:path===undefined?{}:{path}})))
  server.registerTool('workspace_search', {title:'Search an authorized project',
    description:'Searches bounded text files in a project registered and explicitly selected in Parallax desktop. Protected files and symlinks are skipped; results use project-relative paths.',
    inputSchema:{...projectScope,query:z.string().min(1).max(2000),regex:z.boolean().optional(),max_results:z.number().int().min(1).max(100).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false},
  },async ({project_id,query,regex,max_results})=>readRuntime(()=>inspectWorkspace({project_id,tool:'workspace_search',arguments:{query,...(regex===undefined?{}:{regex}),...(max_results===undefined?{}:{max_results})}})))
  server.registerTool('git_readonly', {title:'Read authorized project Git state',
    description:'Reads status, diff, log or HEAD summary for a project registered and explicitly selected in Parallax desktop. No Git hooks, external diff, network, or writes.',
    inputSchema:{...projectScope,operation:z.enum(['status','diff','log','show']).optional()},annotations:{readOnlyHint:true,openWorldHint:false},
  },async ({project_id,operation})=>readRuntime(()=>inspectWorkspace({project_id,tool:'git_readonly',arguments:operation?{operation}:{}})))

  server.registerTool('mission_list', {
    title:'List project missions',
    description:'Lists bounded mission summaries for one project registered in Parallax. Read-only; does not start, resume, pause or change a mission.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),limit:z.number().int().min(1).max(200).optional(),cursor:z.string().regex(/^[0-9]{1,16}$/).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async ({project_id,limit,cursor}) => readRuntime(() => runtimeBridge.listMissions({project_id,limit:limit??50,...(cursor?{cursor}:{})})))

  server.registerTool('runtime_mission_list', {
    title:'List selected runtime missions',
    description:'Reads bounded mission summaries from the currently selected DZ23 runtime workspace. Unlike mission_list, this uses the selected runtime project and does not accept a project ID.',
    inputSchema:{limit:z.number().int().min(1).max(200).optional(),cursor:z.string().regex(/^[0-9]{1,16}$/).optional()},
    annotations:{readOnlyHint:true,idempotentHint:true,openWorldHint:false},
  },async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_list',arguments:input},{signal:extra.signal}))

  server.registerTool('mission_status', {
    title:'Read mission status',
    description:'Reads a bounded mission status, usage and proposal file metadata for a mission under its registered project. Staged file contents are omitted.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),mission_id:z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/)},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async ({project_id,mission_id}) => readRuntime(() => runtimeBridge.missionStatus({project_id,mission_id})))

  server.registerTool('mission_status_job', {
    title:'Read DZ23 mission job status',
    description:'Reads the original DZ23 asynchronous job status and recovery projection. It does not start, resume, retry or dispatch work. Supply project_id and mission_id after a runtime restart to inspect persisted job state.',
    inputSchema:{job_id:z.string().min(1).max(128),project_id:z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/).optional(),mission_id:z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async ({job_id,project_id,mission_id},extra)=>inspectAgentRuntimeTool({tool:'mission_status_job',arguments:{job_id,...(project_id?{project_id}:{}),...(mission_id?{mission_id}:{})}},{signal:extra.signal}))

  server.registerTool('mission_claim', {
    title:'Claim a DZ23 mission lease',
    description:'Claims or renews a cooperative lease for a DZ23 runtime mission in the workspace currently selected in Parallax Desktop. A lease coordinates cooperating harnesses; it is not authentication. The returned lease token is sensitive and is required for renewal or release. This call does not invoke a model.',
    inputSchema:{mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),identity:z.string().min(1).max(128),lease_ms:z.number().int().min(1000).max(3600000).optional(),lease_token:z.string().min(1).max(128).optional()},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async ({mission_id,identity,lease_ms,lease_token},extra)=>inspectAgentRuntimeTool({tool:'mission_claim',arguments:{mission_id,identity,...(lease_ms===undefined?{}:{lease_ms}),...(lease_token===undefined?{}:{lease_token})}},{signal:extra.signal}))

  server.registerTool('mission_release', {
    title:'Release a DZ23 mission lease',
    description:'Releases a cooperative lease for a DZ23 runtime mission in the workspace currently selected in Parallax Desktop. The token must come from mission_claim. A lease coordinates cooperating harnesses; it is not authentication. This call does not invoke a model.',
    inputSchema:{mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),token:z.string().min(1).max(128)},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async ({mission_id,token},extra)=>inspectAgentRuntimeTool({tool:'mission_release',arguments:{mission_id,token}},{signal:extra.signal}))

  server.registerTool('mission_staged_proposals', {
    title:'Read staged mission proposals',
    description:'Lists bounded metadata, paths and integrity hashes for staged file proposals in the selected DZ23 mission. Use mission_staged_proposal_read to retrieve one base or proposed file as Base64 for independent review. This tool does not apply or approve changes.',
    inputSchema:{mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/)},
    annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false},
  },async ({mission_id},extra)=>inspectAgentRuntimeTool({tool:'mission_staged_proposals',arguments:{mission_id}},{signal:extra.signal}))

  server.registerTool('mission_staged_proposal_read', {
    title:'Read one staged proposal file',
    description:'Reads one exact base or proposed file from a staged DZ23 mission proposal. The runtime validates the mission, task and relative path; each source part is bounded to 256 KiB and returned as Base64 with its SHA-256 and proposal digest. No workspace file is read or changed.',
    inputSchema:{mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),task_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),path:z.string().min(1).max(4096),part:z.enum(['base','proposal'])},
    annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false},
  },async ({mission_id,task_id,path,part},extra)=>inspectAgentRuntimeTool({tool:'mission_staged_proposal_read',arguments:{mission_id,task_id,path,part}},{signal:extra.signal}))

  server.registerTool('mission_staged_proposals_discard', {
    title:'Request staged proposal discard',
    description:'Requests discard of staged DZ23 mission proposals in the selected workspace. Parallax requires native owner confirmation and the exact current proposal digest. The runtime refuses discard until every mission task is terminal. This removes staged memory data only; project files are not changed.',
    inputSchema:{mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),expected_digest:z.string().regex(/^[a-f0-9]{64}$/)},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:true},
  },async ({mission_id,expected_digest},extra)=>inspectAgentRuntimeTool({tool:'mission_staged_proposals_discard',arguments:{mission_id,expected_digest}},{signal:extra.signal}))

  server.registerTool('budget_reservations_list', {
    title:'List active mission budget reservations',
    description:'Reads a bounded page of unsettled provider-call reservations and their latest persisted attempt state for the workspace currently selected in Parallax Desktop. This is a local project-scoped read; it does not call providers, settle or release reservations. Results can change while calls settle.',
    inputSchema:{limit:z.number().int().min(1).max(200).optional(),offset:z.number().int().min(0).max(99999).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false},
  },async ({limit,offset},extra)=>inspectAgentRuntimeTool({tool:'budget_reservations_list',arguments:{...(limit===undefined?{}:{limit}),...(offset===undefined?{}:{offset})}},{signal:extra.signal}))

  server.registerTool('budget_system_reservations_list', {title:'List system provider budget reservations',
    description:'Read-only account-wide inventory of unsettled system provider reservations. Requires a dedicated local admin:inventory grant. It may include provider/model names, reserved cost, attempt state and opaque audit digests/actors; it never returns credentials, prompts or provider bodies. This tool does not settle or release reservations and does not call a provider.',
    inputSchema:{limit:z.number().int().min(1).max(200).optional(),offset:z.number().int().min(0).max(99999).optional()},
    annotations:{readOnlyHint:true,idempotentHint:true,openWorldHint:false}},
    async ({limit,offset},extra)=>inspectAgentRuntimeTool({tool:'budget_system_reservations_list',arguments:{...(limit===undefined?{}:{limit}),...(offset===undefined?{}:{offset})}},{signal:extra.signal}))

  const systemReconcileBase={attempt_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
    provider_call_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
    reservation_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
    expected_event_digest:z.string().regex(/^[a-f0-9]{64}$/),evidence_kind:z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),evidence_digest:z.string().regex(/^[a-f0-9]{64}$/)}
  server.registerTool('budget_system_reconcile', {title:'Record an unresolved system call review',
    description:'Requests a local audit record for an uncertain system provider call. Parallax asks for native owner confirmation. The review leaves the reservation active, does not settle accounting and never retries the provider call.',
    inputSchema:{action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),...systemReconcileBase},
    annotations:{readOnlyHint:false,idempotentHint:true,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'budget_system_reconcile',arguments:input},{signal:extra.signal}))
  const systemUsageSchema=z.object({input_tokens:z.number().int().min(0),output_tokens:z.number().int().min(0),total_tokens:z.number().int().min(0),
    reported_cost_usd:z.number().finite().min(0).nullable(),cost_source:z.enum(['provider_usage','unknown'])}).strict()
  server.registerTool('budget_system_reconcile_decide', {title:'Confirm a system call reconciliation decision',
    description:'Requests a terminal local accounting decision for an unresolved system provider call. A distinct approver grant is required and Parallax asks for native owner confirmation. confirmed_not_applied releases the reservation without usage; confirmed_applied records the supplied provider usage and releases it atomically. Neither decision retries a provider call. Do not assert usage without verified provider evidence.',
    inputSchema:{action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),resolves_action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
      ...systemReconcileBase,expected_open_digest:z.string().regex(/^[a-f0-9]{64}$/),decision:z.enum(['confirmed_not_applied','confirmed_applied']),usage:systemUsageSchema.optional()},
    annotations:{readOnlyHint:false,idempotentHint:true,openWorldHint:false}},
    async (input,extra)=>{
      if(input.decision==='confirmed_applied'&&!input.usage) return text('A confirmed_applied decision requires verified provider usage.',true)
      if(input.decision==='confirmed_not_applied'&&input.usage) return text('A confirmed_not_applied decision cannot include provider usage.',true)
      return inspectAgentRuntimeTool({tool:'budget_system_reconcile_decide',arguments:input},{signal:extra.signal})
    })

  const reconciliationPreviewFields={mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
    task_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),task_attempt_id:z.string().uuid(),
    task_generation:z.number().int().min(1),plan_hash:z.string().regex(/^[a-f0-9]{64}$/),expected_sequence:z.number().int().min(0)}
  server.registerTool('mission_task_reconciliation_preview', {title:'Preview uncertain mission task reconciliation',
    description:'Read-only preview of the selected project’s uncertain mission task attempt and correlated provider-call records. It returns compare-and-swap evidence; a digest binds stored metadata but does not prove external evidence authenticity. It does not change task, budget or job state.',
    inputSchema:reconciliationPreviewFields,annotations:{readOnlyHint:true,idempotentHint:true,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_task_reconciliation_preview',arguments:input},{signal:extra.signal}))
  const reconciliationOpenFields={action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
    task_id:reconciliationPreviewFields.task_id,task_attempt_id:reconciliationPreviewFields.task_attempt_id,
    task_generation:reconciliationPreviewFields.task_generation,plan_hash:reconciliationPreviewFields.plan_hash,
    expected_sequence:reconciliationPreviewFields.expected_sequence,expected_call_set_digest:z.string().regex(/^[a-f0-9]{64}$/),
    reason:z.string().min(1).max(1000),evidence_kind:z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),evidence_digest:z.string().regex(/^[a-f0-9]{64}$/)}
  server.registerTool('mission_task_reconciliation_open', {title:'Record unresolved mission task review',
    description:'Records a project-scoped unresolved review for the selected project’s uncertain DAG task. Parallax asks for native owner confirmation. Compare-and-swap binds the task and stored provider-call outcomes; the action does not change task state, settle budget, release dependents, dispatch or redrive. Evidence digests do not prove source authenticity.',
    inputSchema:{...reconciliationPreviewFields,...reconciliationOpenFields},
    annotations:{readOnlyHint:false,idempotentHint:true,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_task_reconciliation_open',arguments:input},{signal:extra.signal}))
  server.registerTool('mission_task_reconciliation_decide', {title:'Approve uncertain mission task reconciliation',
    description:'Records a confirmed_not_applied decision for a previously opened project-scoped review. Requires a separate approval grant and native owner confirmation. It releases only the matching submitted reservation and keeps the DAG task uncertain; it does not mark success, unblock dependents or dispatch. Evidence digests do not prove source authenticity.',
    inputSchema:{...reconciliationPreviewFields,...reconciliationOpenFields,
      resolves_action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
      expected_open_digest:z.string().regex(/^[a-f0-9]{64}$/),decision:z.literal('confirmed_not_applied')},
    annotations:{readOnlyHint:false,idempotentHint:true,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_task_reconciliation_decide',arguments:input},{signal:extra.signal}))
  server.registerTool('mission_task_dlq_redrive_preview', {title:'Preview a dead-letter task redrive',
    description:'Read-only check that a dead-letter task’s stored attempts and provider ledger permit safe redrive. Supply the exact original DAG plan. This checks stored classifications only; it cannot prove external evidence authenticity and does not start a model call.',
    inputSchema:{...reconciliationPreviewFields,nodes:z.array(dz23MissionDagNodeSchema).min(1).max(30)},
    annotations:{readOnlyHint:true,idempotentHint:true,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_task_dlq_redrive_preview',arguments:input},{signal:extra.signal}))
  const redriveEvidenceFields={reason:z.string().min(1).max(1000),evidence_kind:z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),evidence_digest:z.string().regex(/^[a-f0-9]{64}$/)}
  server.registerTool('mission_task_reconciliation_redrive', {title:'Authorize a new mission task generation',
    description:'After the runtime verifies an independent confirmed_not_applied decision, requests a fresh fenced generation of the exact original task. Parallax requires native owner confirmation. It may start provider calls and incur cost; the prior attempt is never replayed, and the runtime performs fresh budget admission. An external mission lease must be released first.',
    inputSchema:{mission_id:reconciliationPreviewFields.mission_id,action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
      resolves_terminal_action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),expected_terminal_digest:z.string().regex(/^[a-f0-9]{64}$/),
      task_id:reconciliationPreviewFields.task_id,task_attempt_id:reconciliationPreviewFields.task_attempt_id,task_generation:reconciliationPreviewFields.task_generation,
      plan_hash:reconciliationPreviewFields.plan_hash,expected_sequence:reconciliationPreviewFields.expected_sequence,expected_call_set_digest:z.string().regex(/^[a-f0-9]{64}$/),
      nodes:z.array(dz23MissionDagNodeSchema).min(1).max(30),...redriveEvidenceFields},
    annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:true}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_task_reconciliation_redrive',arguments:input},{signal:extra.signal}))
  server.registerTool('mission_task_dlq_redrive', {title:'Authorize a safe dead-letter task redrive',
    description:'Requests one fresh fenced generation only after the runtime verifies the exact original plan, exhausted task state and that every prior call failed before effect. Parallax requires native owner confirmation. It may start provider calls and incur cost; the runtime performs fresh budget admission and does not replay a prior attempt.',
    inputSchema:{mission_id:reconciliationPreviewFields.mission_id,action_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
      expected_task_digest:z.string().regex(/^[a-f0-9]{64}$/),task_id:reconciliationPreviewFields.task_id,task_attempt_id:reconciliationPreviewFields.task_attempt_id,
      task_generation:reconciliationPreviewFields.task_generation,plan_hash:reconciliationPreviewFields.plan_hash,expected_sequence:reconciliationPreviewFields.expected_sequence,
      expected_call_set_digest:z.string().regex(/^[a-f0-9]{64}$/),nodes:z.array(dz23MissionDagNodeSchema).min(1).max(30),...redriveEvidenceFields},
    annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:true}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'mission_task_dlq_redrive',arguments:input},{signal:extra.signal}))

  const eraseScopeFields={mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/).optional()}
  server.registerTool('memory_erase_preview', {title:'Preview project memory erasure',
    description:'Read-only preview of deleting memory for the currently selected project, or one mission when mission_id is supplied. Returns a single-use, five-minute challenge. Active jobs, live leases or orphaned active state block confirmation. Configured automatic backups are rewritten during confirmed erasure; external manual backups are NOT_VERIFIED.',
    inputSchema:eraseScopeFields,annotations:{readOnlyHint:true,idempotentHint:false,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'memory_erase_preview',arguments:input},{signal:extra.signal}))
  server.registerTool('memory_erase_confirm', {title:'Confirm project memory erasure',
    description:'Destructively deletes the exact selected project memory, or one mission, bound to a fresh preview challenge. Parallax requires a separate native owner confirmation. Active work is rechecked and blocks erasure; configured automatic backups are validated and rewritten. Workspace files are not changed. External manual backups remain NOT_VERIFIED.',
    inputSchema:{...eraseScopeFields,challenge:z.string().min(32).max(128)},annotations:{readOnlyHint:false,idempotentHint:false,destructiveHint:true,openWorldHint:false}},
    async (input,extra)=>inspectAgentRuntimeTool({tool:'memory_erase_confirm',arguments:input},{signal:extra.signal}))

  const checkpointText=z.string().max(8000)
  const checkpointList=z.array(z.string().min(1).max(2000)).max(200)
  server.registerTool('memory_checkpoint', {title:'Save a DZ23 mission checkpoint',
    description:'Persists a bounded local handoff checkpoint for the mission in the currently selected project. Include lease_token when a live mission lease requires it. Do not store credentials, OAuth tokens, personal data or provider secrets. This writes project-scoped runtime memory and does not call a model. Omitted list fields are not replaced.',
    inputSchema:{mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),lease_token:z.string().min(1).max(128).optional(),
      next_action:z.string().max(4000).optional(),status:z.enum(['active','partial','blocked','paused','done','completed','failed','cancelled']).optional(),
      summary:checkpointText.optional(),goal:z.string().max(8000).optional(),acceptance_criteria:checkpointList.optional(),decisions:checkpointList.optional(),
      invariants:checkpointList.optional(),completed_tasks:checkpointList.optional(),active_tasks:checkpointList.optional(),blocked_tasks:checkpointList.optional(),
      next_tasks:checkpointList.optional(),known_failures:checkpointList.optional(),files_read:checkpointList.optional(),files_changed:checkpointList.optional(),
      artifacts:checkpointList.optional(),tests:z.object({passed:checkpointList.optional(),failed:checkpointList.optional(),pending:checkpointList.optional()}).strict().optional(),
      merge:z.enum(['append','replace']).optional()},
    annotations:{readOnlyHint:false,idempotentHint:false,openWorldHint:false,destructiveHint:false}},
    async ({mission_id,...checkpoint},extra)=>inspectAgentRuntimeTool({tool:'memory_checkpoint',arguments:{mission_id,...checkpoint}},{signal:extra.signal}))

  server.registerTool('context_handoff_create', {
    title:'Create a portable context package',
    description:'Creates a context-only V2 package from explicitly supplied text and metadata. Does not read project files, transfer native sessions or contact providers. Review the returned package before sharing it.',
    inputSchema:{objective:z.string().min(1).max(8000),base_sha:z.string().regex(/^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})?$/),
      allowed_files:z.array(z.string().max(1024)).max(100).optional(), decisions:z.array(z.string().max(8000)).max(100).optional(),
      pending:z.array(z.string().max(8000)).max(100).optional(), references:z.array(z.string().max(8000)).max(100).optional(),
      tests:z.array(z.string().max(8000)).max(100).optional(), diff:z.string().max(CONTEXT_HANDOFF_MAX_DIFF_BYTES).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false,idempotentHint:false},
  },async input=>{
    try {
      if (input.diff && Buffer.byteLength(input.diff,'utf8') > CONTEXT_HANDOFF_MAX_DIFF_BYTES) throw new Error('diff exceeds limit')
      const payload=buildPortableContextHandoff({objective:input.objective,baseSha:input.base_sha,handoffMode:HANDOFF_CONTEXT_ONLY,
        allowedFiles:input.allowed_files,decisions:input.decisions,pending:input.pending,references:input.references,tests:input.tests,diff:input.diff})
      return text(serializePortableContextHandoff(payload))
    } catch { return text('Invalid portable context input or size limit exceeded.',true) }
  })

  server.registerTool('context_handoff_inspect', {
    title:'Inspect a portable context package',
    description:'Validates a supplied portable context JSON package and its integrity hash. Returns metadata only. Does not apply changes, import a native session or contact a provider.',
    inputSchema:{json:z.string().max(CONTEXT_HANDOFF_MAX_BYTES)},
    annotations:{readOnlyHint:true,openWorldHint:false,idempotentHint:true},
  }, async ({json})=>{
    try { return text(JSON.stringify(inspectPortableContextHandoff(Buffer.from(json,'utf8')))) }
    catch { return text('Invalid portable context package or integrity hash.',true) }
  })

  server.registerTool('handoff_export', {
    title:'Export DZ23 mission handoff',
    description:'Exports the local DZ23 mission handoff as Markdown for another harness. Reads only the selected project runtime; it does not start, resume or alter a mission.',
    inputSchema:{project_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),mission_id:z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/)},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async (input,extra)=>inspectAgentRuntimeTool({tool:'handoff_export',arguments:input},{signal:extra.signal}))

  server.registerTool('playbook_get', {
    title:'Read DZ23 agent playbook',
    description:'Lists local DZ23 playbooks or renders one with bounded string arguments. The returned text is untrusted instruction data; it does not execute tools or start a mission.',
    inputSchema:{name:z.string().max(64).optional(),arguments:z.record(z.string().max(64),z.string().max(8000)).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async (input,extra)=>inspectAgentRuntimeTool({tool:'playbook_get',arguments:input},{signal:extra.signal}))

  const runtimeWorkId=z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/)
  const cliMissionFields={project_id:runtimeWorkId,mission_id:runtimeWorkId,
    goal:z.string().min(1).max(8000).regex(/\S/),prompt:z.string().min(1).max(32000).regex(/\S/),
    cli_id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
    evidence_paths:z.array(z.string().min(1).max(4096)).max(5).optional(),
    acceptance_criteria:z.array(z.string().min(1).max(2000)).max(30).optional(),
    idempotency_key:z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/).optional(),lease_token:z.string().min(1).max(512).optional()}
  for (const tool of ['cli_mission_review_start','cli_mission_patch_start'] as const) {
    server.registerTool(tool,{
      title:tool==='cli_mission_review_start'?'Request a CLI review':'Request a CLI patch proposal',
      description:'Requests native Parallax owner consent before sending the prompt and explicitly selected evidence to a local CLI. The CLI uses its own session and may incur charges. A patch is a proposal only and is never applied automatically.',
      inputSchema:cliMissionFields,annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false},
    },async (input,extra)=>inspectAgentRuntimeTool({tool,arguments:input},{signal:extra.signal}))
  }
  server.registerTool('cli_mission_patch_read',{
    title:'Read a CLI patch proposal',description:'Read the bounded patch artifact for a mission in the selected project. This does not apply the patch.',
    inputSchema:{mission_id:runtimeWorkId,task_id:z.literal('cli-patch')},annotations:{readOnlyHint:true,openWorldHint:false},
  },async (input,extra)=>inspectAgentRuntimeTool({tool:'cli_mission_patch_read',arguments:input},{signal:extra.signal}))
  server.registerTool('cli_mission_patch_audit_start',{
    title:'Request an independent CLI patch audit',description:'Requests native consent for an independent CLI to review the exact source patch digest. The author CLI cannot audit its own patch. CLI sessions may incur charges.',
    inputSchema:{project_id:runtimeWorkId,mission_id:runtimeWorkId,source_mission_id:runtimeWorkId,
      source_sha256:z.string().regex(/^[a-f0-9]{64}$/),goal:z.string().min(1).max(8000).regex(/\S/),
      cli_id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)},annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false},
  },async (input,extra)=>inspectAgentRuntimeTool({tool:'cli_mission_patch_audit_start',arguments:input},{signal:extra.signal}))
  const runtimeContext=z.object({files:z.array(z.string().min(1).max(4096)).max(50).optional(),
    search:z.object({query:z.string().min(1).max(2000).regex(/\S/),regex:z.boolean().default(false),max_results:z.number().int().min(1).max(100).default(50)}).strict().optional(),
    git_diff:z.boolean().default(false)}).strict().optional()
  const runtimeStructuredOutput=z.record(z.string(),z.unknown()).refine(value=>JSON.stringify(value).length<=16_384,'output_schema exceeds 16 KiB').optional()
  const runtimeOutputFields={detail:z.enum(['brief','normal','full']).default('normal'),max_response_chars:z.number().int().min(256).max(200_000).optional(),
    output_schema:runtimeStructuredOutput,privacy:z.enum(['auto','local_only','allow_cloud']).default('auto'),
    idempotency_key:z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional(),lease_token:z.string().max(128).optional()}
  const runtimeRouteFields=(strategy:'first'|'round_robin')=>({routing_strategy:z.enum(['first','round_robin','provider_diversity','model_diversity','cost_optimized','latency_optimized']).default(strategy),
    min_distinct_providers:z.number().int().min(1).max(7).optional(),min_distinct_models:z.number().int().min(1).max(7).optional(),strict_diversity:z.boolean().default(false)})
  const runtimeRole=z.enum(['architect','backend','frontend','security','qa','devops','reviewer'])
  const runtimeTaskType=z.enum(['general','code','review','design','security','testing','ops','summary'])
  const runtimeComplexitySignals=z.object({steps:z.number().int().min(0).max(1_000_000).optional(),toolCalls:z.number().int().min(0).max(1_000_000).optional(),
    filesTouched:z.number().int().min(0).max(1_000_000).optional(),constraints:z.number().int().min(0).max(1_000_000).optional(),dependencies:z.number().int().min(0).max(1_000_000).optional(),
    ambiguity:z.number().int().min(0).max(1_000_000).optional(),priorFailures:z.number().int().min(0).max(1_000_000).optional(),highRiskSignals:z.array(z.string().max(64)).max(64).optional()}).strict().optional()
  const runtimeProjectMission={project_id:runtimeWorkId.optional(),mission_id:runtimeWorkId.optional()}
  server.registerTool('delegate', {
    title:'Delegate a task to an AI subagent',
    description:'Runs one bounded subagent task through the DZ23 adaptive provider router. Parallax asks for native owner consent before dispatch. The runtime applies project scope, idempotency, privacy and a fail-closed US$0.10 estimated cost ceiling; unknown or higher estimated cost is refused and provider charges may differ.',
    inputSchema:z.object({...runtimeProjectMission,goal:z.string().min(1).max(8000).regex(/\S/).optional(),prompt:z.string().min(1).max(32000).regex(/\S/),
      role:z.enum(['worker','architect','backend','frontend','security','qa','devops','reviewer']).default('worker'),task_type:runtimeTaskType.optional(),
      complexity_signals:runtimeComplexitySignals,
      target:z.string().max(241).regex(/^(?:auto|[a-z0-9][a-z0-9_-]{0,39}(?::\S{1,200})?)$/).default('auto'),workspace:z.string().max(4096).optional(),context:runtimeContext,
      ...runtimeOutputFields,cache:z.boolean().default(false)}).strict(),
    annotations:{readOnlyHint:false,openWorldHint:true},
  },async (input,extra)=>dispatchConsentedRuntimeTool('delegate',input,{signal:extra.signal}))

  server.registerTool('consensus', {
    title:'Obtain an independent multi-agent review',
    description:'Requests independent subagent reviews using the DZ23 adaptive router. A native Parallax owner confirmation is required before any provider call; price-unknown or above the US$0.10 estimated cost ceiling is blocked.',
    inputSchema:z.object({...runtimeProjectMission,prompt:z.string().min(1).max(32000).regex(/\S/),models:z.number().int().min(2).max(5).default(3),...runtimeRouteFields('round_robin'),
      synthesis:z.enum(['none','heuristic','model']).default('heuristic'),workspace:z.string().max(4096).optional(),context:runtimeContext,...runtimeOutputFields}).strict(),
    annotations:{readOnlyHint:false,openWorldHint:true},
  },async (input,extra)=>dispatchConsentedRuntimeTool('consensus',input,{signal:extra.signal}))

  server.registerTool('swarm_run', {
    title:'Run a parallel specialist subagent swarm',
    description:'Runs specialist agents in parallel and integrates their findings. Native Parallax consent is required; the DZ23 project budget, idempotency checks and US$0.10 estimated cost ceiling govern dispatch. Actual provider charges may differ.',
    inputSchema:z.object({...runtimeProjectMission,goal:z.string().min(1).max(8000).regex(/\S/),roles:z.array(runtimeRole).min(1).max(7).default(['architect','backend','frontend','security','qa','devops','reviewer']),
      max_agents:z.number().int().min(1).max(7).optional(),...runtimeRouteFields('first'),avoid_reviewer_target:z.boolean().default(false),response_mode:z.enum(['summary','full']).default('summary'),
      workspace:z.string().max(4096).optional(),context:runtimeContext,...runtimeOutputFields}).strict(),
    annotations:{readOnlyHint:false,openWorldHint:true},
  },async (input,extra)=>dispatchConsentedRuntimeTool('swarm_run',input,{signal:extra.signal}))

  server.registerTool('cost_estimate', {
    title:'Estimate DZ23 agent call cost',
    description:'Returns the DZ23 upper bound for delegate, consensus or swarm_run calls and tokens, with a cost when local pricing is configured. This is a local estimate and sends no provider request.',
    inputSchema:{tool:z.enum(['delegate','consensus','swarm_run']).optional(),prompt:z.string().max(32_000).optional(),prompt_chars:z.number().int().min(0).max(1_000_000).optional(),models:z.number().int().min(2).max(5).optional(),
      roles:z.array(z.enum(['architect','backend','frontend','security','qa','devops','reviewer'])).max(7).optional(),max_agents:z.number().int().min(1).max(7).optional(),
      synthesis:z.enum(['none','heuristic','model']).optional(),task_type:z.enum(['general','code','review','design','security','testing','ops','summary']).optional()},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async (input,extra)=>inspectAgentRuntimeTool({tool:'cost_estimate',arguments:input},{signal:extra.signal}))

  server.registerTool('routing_explain', {
    title:'Explain DZ23 model routing',
    description:'Returns the local DZ23 route candidates, eligibility and dry-run complexity routing decision. Optional prompt/goal signals refine the estimate. This is local inspection and sends no provider request.',
    inputSchema:{task_type:z.enum(['general','code','review','design','security','testing','ops','summary']).optional(),role:z.enum(['worker','architect','backend','frontend','security','qa','devops','reviewer']).optional(),
      // Accept the original provider-only form as well as the existing explicit
      // model form. The runtime still decides eligibility without making calls.
      target:z.string().max(256).regex(/^(?:[a-z0-9][a-z0-9_-]{0,39}(?::[^\s\x00-\x1f\x7f]{1,200})?|[A-Za-z0-9][A-Za-z0-9._-]{0,63}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127})$/).optional(),prompt:z.string().max(32_000).optional(),goal:z.string().max(8_000).optional(),
      complexity_signals:z.object({steps:z.number().int().min(0).max(1_000_000).optional(),toolCalls:z.number().int().min(0).max(1_000_000).optional(),filesTouched:z.number().int().min(0).max(1_000_000).optional(),
        constraints:z.number().int().min(0).max(1_000_000).optional(),dependencies:z.number().int().min(0).max(1_000_000).optional(),ambiguity:z.number().int().min(0).max(1_000_000).optional(),
        priorFailures:z.number().int().min(0).max(1_000_000).optional(),highRiskSignals:z.array(z.string().max(64)).max(64).optional()}).strict().optional()},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async (input,extra)=>inspectAgentRuntimeTool({tool:'routing_explain',arguments:input},{signal:extra.signal}))

  server.registerTool('account_status', {
    title:'Inspect local AI CLI account status',
    description:'Reports bounded login/configuration states for supported local AI CLIs and their discovery metadata. A refresh may run each supported CLI’s built-in authentication-status command; it makes no model or provider inference request. Credentials, account identifiers and gateway URLs are omitted from the MCP result.',
    inputSchema:{refresh:z.boolean().default(false)},
    annotations:{readOnlyHint:true,openWorldHint:false},
  }, async (input,extra)=>inspectAgentRuntimeTool({tool:'account_status',arguments:input},{signal:extra.signal}))

  server.registerTool('discover_models', {
    title:'Discover provider model catalogs',
    description:'Reads configured provider /models catalogs, which may contact the provider unless cache_only is true. This does not run inference and does not prove a model is usable. Provider URLs, credentials and raw provider errors are omitted.',
    inputSchema:{provider:z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional(),refresh:z.boolean().default(false),cache_only:z.boolean().default(false)},
    annotations:{readOnlyHint:true,openWorldHint:true},
  }, async (input,extra)=>inspectAgentRuntimeTool({tool:'discover_models',arguments:input},{signal:extra.signal}))

  server.registerTool('mission_start_analyze', {
    title:'Analyze the original DZ23 mission_start contract',
    description:'Validates the original mission_start request and reports compatibility blockers locally. This read-only tool never starts, resumes, routes or charges for a mission. Use the separate consented Parallax mission tools for execution.',
    inputSchema:originalMissionStartSchema,
    annotations:{readOnlyHint:true,openWorldHint:false,idempotentHint:true},
  }, async input=>text(JSON.stringify(analyzeOriginalMissionStart(input))))

  server.registerTool('mission_start_original', {
    title:'Start a bounded original DZ23 mission',
    description:'Requests a bounded mission with explicit policy and native desktop consent. API/OAuth policies specify targets, prices and limits. ACP requires distinct registered profiles and the native staged execution and review plan. CLI review or patch policies require projectId and cliId and a matching single-node native plan. CLI uses the selected desktop workspace and may consume account quota. Unsupported plans are rejected.',
    inputSchema:{request:originalMissionStartSchema,policy:originalMissionDispatchPolicySchema},
    annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false},
  },async(input,extra)=>runtimeBridge.startOriginalMission
    ? readRuntime(()=>runtimeBridge.startOriginalMission!(input,{signal:extra.signal}))
    : text('Original mission dispatch is unavailable in this runtime.',true))

  server.registerTool('mission_start_provider', {
    title:'Start a consented API/OAuth provider mission',
    description:'Requests a bounded API/OAuth mission for a registered Parallax project. Include 2-30 DAG nodes, at least one executor and one distinct reviewer, 2-7 targets, declared per-target rates, and an explicit budget. Parallax validates it and displays a native owner-consent dialog before accessing credentials or contacting providers. Reuse the same request_id only when retrying the identical request. This route is distinct from local CLI/ACP execution.',
    inputSchema:{request_id:z.string().uuid(),request:providerMissionRequestSchema},
    annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false},
  },async(input,extra)=>runtimeBridge.startProviderMission
    ? readRuntime(()=>runtimeBridge.startProviderMission!(input,{signal:extra.signal}))
    : text('API/OAuth mission dispatch is unavailable in this runtime.',true))

  server.registerTool('mission_start_acp', {
    title:'Start a consented local ACP mission',
    description:'Requests a bounded local ACP execution and independent read-only review for a registered project. Choose manual executor/reviewer profile IDs or adaptive routing over an explicit candidate profile pool with saved capability, complexity and cost declarations. The Parallax desktop app must be open and the owner must approve the selected route in its native consent dialog. Adaptive model identity and cost remain operator declarations; profile availability is checked locally. The executor stages proposed changes; it does not apply or commit them. Supply a UUID request_id and reuse it unchanged when retrying the same request.',
    inputSchema:{
      request_id:z.string().uuid(),
      project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/),
      goal:z.string().min(1).max(8000),
      task_type:z.enum(['general','code','design','security','testing','ops','summary']).optional(),
      acceptance_criteria:z.array(z.string().min(1).max(2000)).max(10).optional(),
      routing_mode:z.enum(['manual','adaptive']).optional(),
      executor_profile_id:z.string().regex(/^parallax-acp-[a-f0-9]{32}$/).optional(),
      reviewer_profile_id:z.string().regex(/^parallax-acp-[a-f0-9]{32}$/).optional(),
      candidate_profile_ids:z.array(z.string().regex(/^parallax-acp-[a-f0-9]{32}$/)).min(2).max(64).optional(),
    },
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  }, async (input,extra) => (input.routing_mode === 'adaptive'
      ? (input.executor_profile_id !== undefined || input.reviewer_profile_id !== undefined || !input.candidate_profile_ids || new Set(input.candidate_profile_ids).size !== input.candidate_profile_ids.length)
      : (!input.executor_profile_id || !input.reviewer_profile_id || input.executor_profile_id === input.reviewer_profile_id || input.candidate_profile_ids !== undefined))
    ? text('Supply either two distinct executor/reviewer IDs for manual ACP routing, or 2-64 unique candidate IDs for adaptive routing.',true)
    : readRuntime(() => runtimeBridge.startAcpMission(input,{signal:extra.signal})))

  server.registerTool('mission_pause', {
    title:'Request mission pause',
    description:'Pauses either a Parallax project mission (project_id + mission_id) or a DZ23 runtime job (job_id). Both routes require native owner confirmation in Parallax. Runtime job mode accepts an optional lease_token; the result never returns it.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/).optional(),mission_id:z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/).optional(),
      job_id:z.string().min(1).max(128).optional(),lease_token:z.string().min(1).max(512).optional()},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async (input,extra)=>{
    if(input.job_id!==undefined) return input.project_id===undefined&&input.mission_id===undefined
      ? inspectAgentRuntimeTool({tool:'mission_pause',arguments:{job_id:input.job_id,...(input.lease_token===undefined?{}:{lease_token:input.lease_token})}},{signal:extra.signal})
      : text('Runtime job pause takes job_id and optional lease_token only.',true)
    if(input.project_id!==undefined&&input.mission_id!==undefined&&input.lease_token===undefined)
      return readRuntime(()=>runtimeBridge.pauseMission({project_id:input.project_id!,mission_id:input.mission_id!},{signal:extra.signal}))
    return text('Supply either job_id, or both project_id and mission_id.',true)
  })
  server.registerTool('mission_resume', {
    title:'Request mission resume',
    description:'Resumes a Parallax project mission (project_id + mission_id) or an app-owned mission by job_id; standalone DZ23 runtime jobs may also use job_id plus optional lease_token. The desktop app requires native owner confirmation; provider-backed work may incur charges. The lease remains internal for Parallax-owned sessions and is returned only for a standalone runtime resume.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/).optional(),mission_id:z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/).optional(),
      job_id:z.string().min(1).max(128).optional(),lease_token:z.string().min(1).max(512).optional()},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async (input,extra)=>{
    if(input.job_id!==undefined) return input.project_id===undefined&&input.mission_id===undefined
      ? inspectAgentRuntimeTool({tool:'mission_resume',arguments:{job_id:input.job_id,...(input.lease_token===undefined?{}:{lease_token:input.lease_token})}},{signal:extra.signal})
      : text('Runtime job resume takes job_id and optional lease_token only.',true)
    if(input.project_id!==undefined&&input.mission_id!==undefined&&input.lease_token===undefined)
      return readRuntime(()=>runtimeBridge.resumeMission({project_id:input.project_id!,mission_id:input.mission_id!},{signal:extra.signal}))
    return text('Supply either job_id, or both project_id and mission_id.',true)
  })
  server.registerTool('mission_cancel', {
    title:'Request mission cancellation',
    description:'Cancels either a Parallax project mission (project_id + mission_id) or a DZ23 runtime job (job_id). Both routes require native owner confirmation in Parallax. Runtime job mode accepts an optional lease_token; the result never returns it.',
    inputSchema:{project_id:z.string().regex(/^parallax-[a-f0-9]{32}$/).optional(),mission_id:z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/).optional(),
      job_id:z.string().min(1).max(128).optional(),lease_token:z.string().min(1).max(512).optional()},
    annotations:{readOnlyHint:false,openWorldHint:false,destructiveHint:false},
  },async (input,extra)=>{
    if(input.job_id!==undefined) return input.project_id===undefined&&input.mission_id===undefined
      ? inspectAgentRuntimeTool({tool:'mission_cancel',arguments:{job_id:input.job_id!,...(input.lease_token===undefined?{}:{lease_token:input.lease_token})}},{signal:extra.signal})
      : text('Runtime job cancellation takes job_id and optional lease_token only.',true)
    if(input.project_id!==undefined&&input.mission_id!==undefined&&input.lease_token===undefined)
      return readRuntime(()=>runtimeBridge.cancelMission({project_id:input.project_id!,mission_id:input.mission_id!},{signal:extra.signal}))
    return text('Supply either job_id, or both project_id and mission_id.',true)
  })

  /** Resolves model references, first fetching (briefly) any model list not cached yet, for names and capabilities. */
  async function resolveAll(refs: string[]) {
    const providers = new Set<ProviderState>()
    for (const ref of refs) {
      const result = registry.resolveModel(ref)
      if (!('error' in result)) providers.add(result.provider)
    }
    await Promise.all([...providers].map((p) => registry.models(p, { signal: AbortSignal.timeout(3000) })))
    return refs.map((ref) => ({ ref, result: registry.resolveModel(ref) }))
  }

  /** Waits for a job (up to the limit), reporting progress to hosts that asked for it. */
  async function respond(job: AnyJob, extra: Extra): Promise<CallToolResult> {
    const progressToken = extra._meta?.progressToken
    const stopProgress =
      progressToken === undefined
        ? () => undefined
        : job.onChange(() => {
            const { done, total, message } = job.progress
            void extra
              .sendNotification({ method: 'notifications/progress', params: { progressToken, progress: done, total, message } })
              .catch(() => undefined)
          })
    try {
      if (progressToken !== undefined) {
        const {done, total, message} = job.progress
        await extra.sendNotification({method:'notifications/progress', params:{progressToken,progress:done,total,message}}).catch(() => undefined)
      }
      await job.wait(waitMs, extra.signal)
    } finally {
      stopProgress()
    }
    if (job instanceof AskJob) {
      const failed = job.finished && job.replies.every((r) => r.status === 'error' || r.status === 'stopped')
      return text(formatAsk(job, maxChars), failed)
    }
    const failed = job.finished && !job.turns.some((t) => t.status === 'done')
    return text(formatGroup(job, maxChars), failed)
  }

  server.registerTool(
    'list_models',
    {
      title: 'List models',
      description:
        'Shows which AI providers Parallax can use with the API keys the user set up, and the models each one offers, as provider:model ids for ask_models and group_discussion.',
      inputSchema: {
        routing_targets: z.boolean().optional().describe('Read locally eligible DZ23 routing targets instead of querying provider catalogs.'),
        provider: z.string().optional().describe('Only this provider, e.g. "openai" or "openrouter".'),
        search: z.string().optional().describe('Only models whose id or name contains this text, e.g. "sonnet" or "llama".'),
        refresh: z.boolean().optional().describe('Fetch the model lists again instead of using the 10-minute cache.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ provider, search, refresh, routing_targets }, extra) => {
      if (routing_targets) {
        if (provider!==undefined || search!==undefined || refresh!==undefined) return text('routing_targets cannot be combined with catalog filters.',true)
        return inspectAgentRuntimeTool({tool:'list_models',arguments:{}},{signal:extra.signal})
      }
      await registry.refresh()
      let providers = registry.all()
      if (provider) {
        const wanted = registry.get(provider.trim().toLowerCase())
        if (!wanted) return text(`Unknown provider "${provider}". Providers: ${providers.map((p) => p.id).join(', ')}.`, true)
        providers = [wanted]
      }
      const needle = search?.trim().toLowerCase()
      const limit = needle ? 100 : provider ? 300 : 25
      const sections: string[] = []
      const notSetUp: string[] = []
      const notRunning: string[] = []
      const listings = await Promise.all(
        providers.map(async (state) => ({ state, listing: state.problem ? undefined : await registry.models(state, { refresh, signal: extra.signal }) })),
      )
      for (const { state, listing } of listings) {
        if (!listing) {
          notSetUp.push(`${state.id} (${state.problem})`)
          continue
        }
        if (listing.error && state.keyless && !provider) {
          notRunning.push(`${state.id} at ${state.config.baseUrl}`)
          continue
        }
        const head = `${state.preset.name} [${state.id}]: ${listing.error ? `error: ${listing.error}` : `ready, ${describeSource(state)}`}`
        if (!listing.models) {
          sections.push(head)
          continue
        }
        const models = listing.models.filter((m) => !needle || m.id.toLowerCase().includes(needle) || m.label?.toLowerCase().includes(needle))
        if (needle && !models.length) continue
        const lines = models.slice(0, limit).map((m) => `  ${state.id}:${m.id}${m.label && m.label !== m.id ? `  (${m.label})` : ''}`)
        if (models.length > limit) lines.push(`  …and ${models.length - limit} more. Narrow with search or provider.`)
        if (!models.length) lines.push('  (the provider listed no models)')
        sections.push([head, ...lines].join('\n'))
      }

      const out: string[] = []
      if (sections.length) out.push(sections.join('\n\n'))
      else if (needle) out.push(`No models match "${search}".`)
      if (notSetUp.length && !needle) out.push(`Not set up: ${notSetUp.join(', ')}. The user can add keys with configure_keys.`)
      if (notRunning.length && !needle) out.push(`Not running on this computer: ${notRunning.join(', ')}.`)
      const anthropic = registry.get('anthropic')
      if (anthropic?.problem && server.server.getClientVersion()?.name === 'claude-code' && (!provider || anthropic === providers[0])) {
        out.push(CLAUDE_PLAN_HINT)
      }
      if (!provider && !listings.some(({ listing }) => listing?.models)) {
        out.push(
          'No provider can be reached yet, so call configure_keys to let the user add API keys in their browser. ' +
            'To try the tools without keys, the simulated models demo:demo-concise, demo:demo-thorough and demo:demo-skeptic give canned replies (not real model output).',
        )
      }
      return text(out.join('\n\n'))
    },
  )

  server.registerTool(
    'ask_models',
    {
      title: 'Ask models',
      description:
        "Sends one prompt to several AI models at once and returns each model's answer, for second opinions, comparing models or cross-checking an answer. " +
        'The models see only this prompt (not your conversation), so include all the context they need. ' +
        'If some models are still answering when the call returns, the result says so and gives a job_id for get_results.',
      inputSchema: {
        prompt: z.string().min(1).describe('The full message to send to every model.'),
        models: z
          .array(z.string())
          .min(1)
          .max(8)
          .optional()
          .describe('provider:model ids from list_models, e.g. ["anthropic:claude-opus-5-5", "openai:gpt-5"]. Optional when the user set default models.'),
      system: z.string().optional().describe('A system prompt for every model.'),
      master: z.string().optional().describe("The app's master instruction; applied before the system prompt."),
        max_output_tokens: z.number().int().min(16).max(128_000).optional().describe('Output limit per model, including any thinking (default 8000).'),
        temperature: z.number().min(0).max(2).optional().describe('Sampling temperature, for models that accept one.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
      async ({ prompt, models, system, master, max_output_tokens, temperature }, extra) => {
      const reservation = jobs.reserve()
      if (!reservation) return text('The Parallax MCP job limit has been reached. Wait for an active job to finish or stop one with get_results before starting another.', true)
      try {
        await registry.refresh()
        const refs = [...new Set((models?.length ? models : defaultModels).map((m) => m.trim()).filter(Boolean))]
        if (!refs.length) return text(`Say which models to ask, as provider:model ids. ${readySummary(registry)}`, true)
        const resolved = await resolveAll(refs)
        const targets = resolved.flatMap(({ result }) => ('error' in result ? [] : [result]))
        const problems = resolved.flatMap(({ ref, result }) => ('error' in result ? [{ ref, error: withPlanHint(ref, result.error) }] : []))
        if (!targets.length) return text(`${problems.map((p) => p.error).join('\n')}\n\n${readySummary(registry)}`, true)
        const job = reservation.add(
          new AskJob({
            prompt,
            system,
            master,
            models: targets,
            problems,
            maxOutputTokens: max_output_tokens ?? 8000,
            temperature: temperature ?? null,
          }),
        )
        return await respond(job, extra)
      } finally {
        reservation.release()
      }
    },
  )

  server.registerTool(
    'group_discussion',
    {
      title: 'Group discussion',
      description:
        'Puts several AI models in one conversation: they take turns, each seeing what the others said, for a set number of rounds. ' +
        'Good for debates, critiquing a plan from several angles, or brainstorming. Returns the transcript; long discussions return a job_id for get_results.',
      inputSchema: {
        topic: z.string().min(1).describe('What to discuss: a question, a claim to debate, a draft to critique. Include all the context the models need.'),
        participants: z
          .array(
            z.object({
              model: z.string().describe('provider:model id from list_models.'),
              name: z.string().optional().describe('Display name in the transcript (default: the model name).'),
              persona: z.string().optional().describe('Extra instructions for this participant, e.g. "Argue against the proposal."'),
            }),
          )
          .min(2)
          .max(6),
        rounds: z.number().int().min(1).max(4).optional().describe('How many times each participant speaks (default 2).'),
        order: z.enum(['sequential', 'random']).optional().describe('Speaking order within a round (default sequential).'),
        system: z.string().optional().describe('Instructions shared by every participant.'),
        master: z.string().optional().describe("The app's master instruction; applied before the shared instructions."),
        max_output_tokens_per_turn: z.number().int().min(16).max(32_000).optional().describe('Output limit for each turn (default 1500).'),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
      async ({ topic, participants, rounds, order, system, master, max_output_tokens_per_turn }, extra) => {
      const reservation = jobs.reserve()
      if (!reservation) return text('The Parallax MCP job limit has been reached. Wait for an active job to finish or stop one with get_results before starting another.', true)
      try {
        await registry.refresh()
        const resolved = (await resolveAll(participants.map((p) => p.model))).map(({ result }, i) => ({ p: participants[i], result }))
        const problems = resolved.flatMap(({ p, result }) => ('error' in result ? [withPlanHint(p.model, result.error)] : []))
        if (problems.length) return text(`${problems.join('\n')}\n\n${readySummary(registry)}`, true)
        const taken = new Set<string>()
        const members: GroupMember[] = resolved.map(({ p, result }) => {
          const target = result as ResolvedModel
          const base = p.name?.trim() || target.label
          // "User" and "System" label other speakers in the transcript.
          let name = /^(user|system)$/i.test(base) ? `${base} (AI)` : base
          for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`
          taken.add(name.toLowerCase())
          return { target, name, persona: p.persona?.trim() || undefined }
        })
        const job = reservation.add(
          new GroupJob({
            topic,
            system,
            master,
            members,
            rounds: rounds ?? 2,
            order: order ?? 'sequential',
            maxOutputTokens: max_output_tokens_per_turn ?? 1500,
          }),
        )
        return await respond(job, extra)
      } finally {
        reservation.release()
      }
    },
  )

  server.registerTool(
    'job_snapshot_v1',
    {
      title: 'Read job snapshot',
      description: 'Read bounded metadata for an existing job. While live, total_items counts instantiated turns and next_offset may be null. Poll again and re-read earlier offsets for changes. Check outcome for terminal success.',
      outputSchema: snapshotV1Schema,
      inputSchema: {
        job_id: z.string().uuid(),
        offset: z.number().int().min(0).max(100000).default(0),
        limit: z.number().int().min(1).max(100).default(25),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ job_id, offset, limit }) => {
      const job = jobs.get(job_id)
      if (!job) return text('Job not found.', true)
      const snapshot = jobSnapshotV1(job, offset, limit)
      return { content: [{ type: 'text', text: JSON.stringify(snapshot) }], structuredContent: snapshot }
    },
  )

  server.registerTool(
    'get_results',
    {
      title: 'Get results',
      description:
        'Collects answers from an ask_models or group_discussion job that was still running, waiting a while for more. ' +
        'Without job_id it uses the most recent job, which also helps when a call timed out before returning its job_id. ' +
        'Stopping a job cancels its remaining requests.',
      inputSchema: {
        job_id: z.string().optional().describe('The job_id from ask_models or group_discussion.'),
        stop: z.boolean().optional().describe('Stop the job now and return what it has.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ job_id, stop }, extra) => {
      if (stop && !job_id?.trim()) return text('An explicit job_id is required to stop a job.', true)
      const job = job_id ? jobs.get(job_id) : jobs.latest()
      if (!job) {
        return text(job_id ? `No job "${job_id}". Jobs are kept for 30 minutes after they finish.` : 'There are no Parallax jobs yet.', true)
      }
      if (stop) {
        job.stop()
        await job.wait(5000)
      }
      return respond(job, extra)
    },
  )

  server.registerTool(
    'configure_keys',
    {
      title: 'Set up API keys',
      description:
        "Opens a Parallax page in the user's browser where they can add, test or remove API keys for model providers (Anthropic, OpenAI, Google Gemini, OpenRouter and others). " +
        'Use it when list_models shows no ready provider or the user wants to add one. Keys go from the browser to this computer, never through the chat.',
      inputSchema: {
        provider: z.string().optional().describe('Provider to scroll to, e.g. "gemini".'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ provider }) => {
      await registry.refresh()
      keyPage ??= await startKeyPage({
        registry,
        dataDir,
        onClose: () => {
          keyPage = undefined
        },
      })
      const focus = provider ? registry.get(provider.trim().toLowerCase())?.id : undefined
      const url = focus ? `${keyPage.url}#provider=${focus}` : keyPage.url
      await openUrl(url)
      return text(
        `Opened the Parallax key page in the browser. If it didn't open, the user can visit ${url}\n\n` +
          `Keys are saved on this computer in ${dataDir} and shared with the Parallax web version. ` +
          'When the user says they are done, call list_models to see what is ready.',
      )
    },
  )

  return {
    server,
    registry,
    async close() {
      const jobsSettled = await jobs.stopAllAndWait(5000)
      if (!jobsSettled) console.warn('Parallax MCP shutdown timed out while waiting for active jobs to settle.')
      await keyPage?.close()
      await server.close()
    },
  }
}
