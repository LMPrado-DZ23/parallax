import { providerResultSaveInput, type ProviderResultSaveInput } from '../shared/provider-result-save'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MISSION_TASK_TYPES, type MissionTaskType } from '../shared/mission-task-types'
import { reviewAnalysisInput, type ReviewAnalysisInput, reviewSynthesisInput, type ReviewSynthesisInput } from '../shared/review-synthesis'

const TOKEN = /^[a-f0-9]{64}$/
const PROJECT_ID = /^parallax-[a-f0-9]{32}$/
const MISSION_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
// JSON escaping can expand a 256 KiB result to six bytes per character.
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
// Mission starts wait for an explicit desktop consent decision.
const MISSION_CONSENT_TIMEOUT_MS = 300_000
type RequestControl = {signal?:AbortSignal}

export interface ParallaxRuntimeBridge {
  requestConversationHistory?(id: string, control?: RequestControl): Promise<unknown>
  readConversationHistory?(id: string, capability: string, control?: RequestControl): Promise<unknown>
  revokeConversationHistory?(capability: string, control?: RequestControl): Promise<unknown>
  listProjects(): Promise<unknown>
  initializeProject?(input:{project_id:string;workspace?:string;repository?:string;branch?:string},control?:RequestControl):Promise<unknown>
  listCliInventory(): Promise<unknown>
  listAcpProfiles(): Promise<unknown>
  listMissions(input: {project_id:string;limit:number;cursor?:string}): Promise<unknown>
  missionStatus(input: {project_id:string;mission_id:string}): Promise<unknown>
  startOriginalMission?(input:{request:Record<string,unknown>;policy:unknown},control?:RequestControl):Promise<unknown>
  startProviderMission?(input:{request_id:string;request:Record<string,unknown>},control?:RequestControl):Promise<unknown>
  startAcpMission(input: {request_id:string;project_id:string;goal:string;task_type?:Exclude<MissionTaskType,'review'>;acceptance_criteria?:string[];routing_mode?:'manual'|'adaptive';
    executor_profile_id?:string;reviewer_profile_id?:string;candidate_profile_ids?:string[]},control?:RequestControl): Promise<unknown>
  pauseMission(input: {project_id:string;mission_id:string},control?:RequestControl): Promise<unknown>
  resumeMission(input: {project_id:string;mission_id:string},control?:RequestControl): Promise<unknown>
  cancelMission(input: {project_id:string;mission_id:string},control?:RequestControl): Promise<unknown>
  inspectAgentRuntimeTool?(input:{tool:'mission_list'|'list_models'|'cost_estimate'|'routing_explain'|'mission_status_job'|'handoff_export'|'playbook_get'|'account_status'|'discover_models'|'mission_pause'|'mission_resume'|'mission_cancel'|'mission_claim'|'mission_release'|'mission_staged_proposals'|'mission_staged_proposals_discard'|'mission_staged_proposal_read'|'cli_mission_review_start'|'cli_mission_patch_start'|'cli_mission_patch_audit_start'|'cli_mission_patch_read'|'budget_reservations_list'|'mission_task_reconciliation_preview'|'mission_task_reconciliation_open'|'mission_task_reconciliation_decide'|'mission_task_reconciliation_redrive'|'mission_task_dlq_redrive_preview'|'mission_task_dlq_redrive'|'memory_erase_preview'|'memory_erase_confirm'|'memory_checkpoint'|'budget_system_reservations_list'|'budget_system_reconcile'|'budget_system_reconcile_decide'|'patch_validate_approve'|'patch_validate'|'patch_validate_status'|'patch_validate_cancel';arguments:Record<string,unknown>},control?:RequestControl):Promise<unknown>
  executeConsentedBillableTool?(input:{request_id:string;tool:'delegate'|'consensus'|'swarm_run';arguments:Record<string,unknown>},control?:RequestControl):Promise<unknown>
  inspectProject?(projectId:string): Promise<unknown>
  inspectWorkspace?(input: {project_id:string; tool:'workspace_read'|'workspace_search'|'git_readonly'; arguments:Record<string,unknown>}): Promise<unknown>
  providerInventory(): Promise<unknown>
  analyzeFindings?(input:ReviewAnalysisInput,control?:RequestControl):Promise<unknown>
  synthesizeReviews?(input:ReviewSynthesisInput,control?:RequestControl):Promise<unknown>
  listDesktopTargets(): Promise<unknown>
  changeDesktopTarget(input:{request_id:string;target_id:'claude_code'|'claude_desktop'|'codex';action:'connect'|'disconnect'},control?:RequestControl):Promise<unknown>
  resultsPolicy?():Promise<unknown>
  listStoredResults?(input:{request_id:string},control?:RequestControl):Promise<unknown>
  exportStoredResult?(input:{request_id:string;result_id:string},control?:RequestControl):Promise<unknown>
  readStoredResult?(input:{request_id:string;result_id:string},control?:RequestControl):Promise<unknown>
  saveStoredResult?(input:ProviderResultSaveInput,control?:RequestControl):Promise<unknown>
  deleteStoredResult?(input:{request_id:string;result_id:string},control?:RequestControl):Promise<unknown>
  setResultsPolicy?(input:{request_id:string;enabled:boolean},control?:RequestControl):Promise<unknown>
  routingStatus?():Promise<unknown>
  setRoutingPolicy?(input:{request_id:string;allow_fallback:boolean;max_attempts:number},control?:RequestControl):Promise<unknown>
  providerCatalog():Promise<unknown>
  providerGatewayStatus():Promise<unknown>
  verifyModel?(input:{request_id:string;target:string;confirm_billable:true;base_url:string;auth_source:'key'|'oauth';input_price_per_million_usd:number;output_price_per_million_usd:number;timeout_ms?:number;max_output_tokens?:number},control?:RequestControl):Promise<unknown>
  healthCheck?(input:{targets:Record<string,unknown>[];selection?:{mode:'lowest_estimated_cost';max_targets:number};confirm_billable:true;estimated_budget_usd:number},control?:RequestControl):Promise<unknown>
  beginProviderOAuth(input:{request_id:string;provider_name:string},control?:RequestControl): Promise<unknown>
  cancelProviderOAuth(input:{request_id:string;provider_name:string},control?:RequestControl): Promise<unknown>
}

type Descriptor = {version:1;url:string;token:string}

export function createParallaxRuntimeBridge(dataDir: string, fetchImpl: typeof fetch = fetch): ParallaxRuntimeBridge {
  if (typeof dataDir !== 'string' || !dataDir) throw new TypeError('Parallax data directory is required')
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required')
  const descriptorPath = join(dataDir,'dz23-mcp-runtime.json')
  async function descriptor(): Promise<Descriptor> {
    const stat = await lstat(descriptorPath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024) throw new Error('Parallax desktop runtime bridge is unavailable')
    let value: unknown
    try { value = JSON.parse(await readFile(descriptorPath,'utf8')) } catch { throw new Error('Parallax desktop runtime bridge is unavailable') }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Parallax desktop runtime bridge is unavailable')
    const item = value as Record<string,unknown>
    let url: URL
    try { url = new URL(String(item.url)) } catch { throw new Error('Parallax desktop runtime bridge is unavailable') }
    if (item.version !== 1 || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.pathname !== '/' || url.search || url.hash
        || url.username || url.password || typeof item.token !== 'string' || !TOKEN.test(item.token)) {
      throw new Error('Parallax desktop runtime bridge is unavailable')
    }
    return {version:1,url:url.origin,token:item.token}
  }
  async function request(path: string, body?: unknown, callerSignal?: AbortSignal, timeoutMs = 10_000): Promise<unknown> {
    callerSignal?.throwIfAborted()
    const current = await descriptor()
    callerSignal?.throwIfAborted()
    const response = await fetchImpl(`${current.url}/v1/${path}`, {
      method:body === undefined?'GET':'POST',redirect:'error',signal:callerSignal
        ? AbortSignal.any([callerSignal,AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      headers:{authorization:`Bearer ${current.token}`,...(body === undefined?{}:{'content-type':'application/json'})},
      ...(body === undefined?{}:{body:JSON.stringify(body)}),
    })
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
      await response.body?.cancel()
      throw new Error('Parallax desktop runtime returned an oversized response')
    }
    if (!response.body) throw new Error('Parallax desktop runtime returned an invalid response')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let byteLength = 0
    try {
      while (true) {
        const {done,value} = await reader.read()
        if (done) break
        byteLength += value.byteLength
        if (byteLength > MAX_RESPONSE_BYTES) {
          await reader.cancel()
          throw new Error('Parallax desktop runtime returned an oversized response')
        }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const bytes = new Uint8Array(byteLength)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength }
    const raw = new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    let value: unknown
    try { value = JSON.parse(raw) } catch { throw new Error('Parallax desktop runtime returned an invalid response') }
    if (!response.ok) throw new Error('Parallax desktop runtime request failed')
    return value
  }
  return {
    requestConversationHistory(id, control) {
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new TypeError('Invalid conversation ID')
      return request('history/request', { conversation_id: id }, control?.signal, MISSION_CONSENT_TIMEOUT_MS)
    },
    readConversationHistory(id, capability, control) {
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || typeof capability !== 'string' || !/^[a-f0-9]{64}$/.test(capability)) throw new TypeError('Invalid history request')
      return request('history/read', { conversation_id: id, capability }, control?.signal)
    },
    revokeConversationHistory(capability, control) {
      if (typeof capability !== 'string' || !/^[a-f0-9]{64}$/.test(capability)) throw new TypeError('Invalid history capability')
      return request('history/revoke', { capability }, control?.signal)
    },
    listProjects:() => request('projects'),
    initializeProject(input,control) {
      if (!PROJECT_ID.test(input.project_id)
          || Object.entries(input).some(([key,value])=>key!=='project_id'&&(key!=='workspace'&&key!=='repository'&&key!=='branch'
            ||typeof value!=='string'||value.length<1||value.length>(key==='branch'?255:1024)||/[\0\r\n]/.test(value)))) throw new TypeError('invalid Parallax project initialization request')
      // Project initialization may start the local runtime (15 s bound) before
      // issuing its bounded MCP call. Keep the desktop bridge alive long enough
      // for both phases, while caller cancellation still aborts the request.
      return request('projects/initialize',input,control?.signal,35_000)
    },
    listCliInventory:() => request('agents/cli-inventory'),
    listAcpProfiles:() => request('acp/profiles'),
    providerInventory:() => request('providers/inventory'),
    analyzeFindings(input,control) {
      return request('reviews/analyze',reviewAnalysisInput.parse(input),control?.signal,120_000)
    },
    synthesizeReviews(input,control) {
      // The local Python sidecar may be cold-starting on the first request.
      return request('reviews/synthesize',reviewSynthesisInput.parse(input),control?.signal,120_000)
    },
    listDesktopTargets:() => request('providers/desktop-targets'),
    changeDesktopTarget(input,control) {
      if (!input||!/^([a-f0-9]{8})-([a-f0-9]{4})-([1-8][a-f0-9]{3})-([89ab][a-f0-9]{3})-([a-f0-9]{12})$/i.test(input.request_id)
          || !['claude_code','claude_desktop','codex'].includes(input.target_id)||!['connect','disconnect'].includes(input.action)) throw new Error('invalid Parallax desktop target action')
      return request('providers/desktop-target-action',input,control?.signal)
    },
    resultsPolicy:() => request('providers/results-policy'),
    listStoredResults(input,control) {
      if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)) throw new TypeError('Invalid result list request')
      return request('providers/results-list',input,control?.signal,300_000)
    },
    exportStoredResult(input,control) {
      if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !/^[a-f0-9]{16}$/.test(input.result_id)) throw new TypeError('Invalid stored result export')
      return request('providers/results-export',input,control?.signal,300_000)
    },
    readStoredResult(input,control) {
      if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !/^[a-f0-9]{16}$/.test(input.result_id)) throw new TypeError('Invalid stored result request')
      return request('providers/results-read',input,control?.signal,300_000)
    },
    saveStoredResult(input,control) {
      const parsed=providerResultSaveInput.parse(input)
      return request('providers/results-save',parsed,control?.signal,300_000)
    },
    deleteStoredResult(input,control) {
      if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !/^[a-f0-9]{16}$/.test(input.result_id)) throw new TypeError('Invalid stored result deletion')
      return request('providers/results-delete',input,control?.signal,300_000)
    },
    setResultsPolicy(input,control) {
      if (!input || Object.keys(input).some(key=>!['request_id','enabled'].includes(key))
          || typeof input.request_id!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || typeof input.enabled!=='boolean') throw new TypeError('Invalid results policy request')
      return request('providers/results-policy',input,control?.signal,300_000)
    },
    routingStatus:() => request('providers/routing-policy'),
    setRoutingPolicy(input,control) {
      if (!input || Object.keys(input).some(key=>!['request_id','allow_fallback','max_attempts'].includes(key))
          || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || typeof input.allow_fallback!=='boolean' || !Number.isInteger(input.max_attempts) || input.max_attempts<1 || input.max_attempts>5
          || (!input.allow_fallback && input.max_attempts!==1)) throw new TypeError('Invalid routing policy request')
      return request('providers/routing-policy',input,control?.signal,300_000)
    },
    providerCatalog:() => request('providers/catalog'),
    providerGatewayStatus:() => request('providers/gateway-status'),
    beginProviderOAuth(input,control) { validateProviderOAuthRequest(input); return request('providers/oauth/begin',input,control?.signal) },
    cancelProviderOAuth(input,control) { validateProviderOAuthRequest(input); return request('providers/oauth/cancel',input,control?.signal) },
    healthCheck(input,control) {
      return request('providers/health-check',input,control?.signal,450_000)
    },
    verifyModel(input,control) {
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !/^[a-z0-9][a-z0-9_-]{0,39}:[^\s,\0\r\n]{1,200}$/i.test(input.target)
          || input.confirm_billable!==true || !['key','oauth'].includes(input.auth_source)
          || typeof input.base_url!=='string' || input.base_url.length>1024
          || ![input.input_price_per_million_usd,input.output_price_per_million_usd].every(value=>Number.isFinite(value)&&value>0&&value<=1_000_000)
          || (input.timeout_ms!==undefined&&(!Number.isSafeInteger(input.timeout_ms)||input.timeout_ms<1000||input.timeout_ms>60000))
          || (input.max_output_tokens!==undefined&&(!Number.isSafeInteger(input.max_output_tokens)||input.max_output_tokens<1||input.max_output_tokens>512))) throw new TypeError('invalid Parallax model verification request')
      return request('providers/verify-model',input,control?.signal,75_000)
    },
    listMissions(input) {
      if (!PROJECT_ID.test(input.project_id) || !Number.isInteger(input.limit) || input.limit<1 || input.limit>200
          || (input.cursor !== undefined && !/^\d{1,16}$/.test(input.cursor))) throw new TypeError('invalid Parallax mission list request')
      return request('missions/list',input)
    },
    missionStatus(input) {
      if (!PROJECT_ID.test(input.project_id) || !MISSION_ID.test(input.mission_id)) throw new TypeError('invalid Parallax mission status request')
      return request('missions/status',input)
    },
    pauseMission(input,control) { validateMissionAction(input); return request('missions/pause',input,control?.signal) },
    resumeMission(input,control) { validateMissionAction(input); return request('missions/resume',input,control?.signal) },
    cancelMission(input,control) { validateMissionAction(input); return request('missions/cancel',input,control?.signal) },
    inspectProject(projectId) {
      if (!PROJECT_ID.test(projectId)) throw new TypeError('invalid Parallax project identifier')
      return request('project/inspect',{project_id:projectId})
    },
    inspectWorkspace(input) {
      if (!PROJECT_ID.test(input.project_id) || !['workspace_read','workspace_search','git_readonly'].includes(input.tool)
          || !input.arguments || typeof input.arguments !== 'object' || Array.isArray(input.arguments)) throw new TypeError('invalid Parallax workspace inspection request')
      const args=input.arguments
      if (input.tool==='workspace_read' && (Object.keys(args).some(key=>!['path'].includes(key))
          || (args.path!==undefined && (typeof args.path!=='string' || args.path.length>4096 || args.path.includes('\0') || args.path.startsWith('/') || args.path.startsWith('\\') || /^[A-Za-z]:/.test(args.path) || args.path.replace(/\\/g,'/').split('/').includes('..'))))) throw new TypeError('invalid Parallax workspace read request')
      if (input.tool==='workspace_search' && (Object.keys(args).some(key=>!['query','regex','max_results'].includes(key))
          || typeof args.query!=='string' || !args.query.trim() || args.query.length>2000 || args.query.includes('\0')
          || (args.regex!==undefined && typeof args.regex!=='boolean') || (args.max_results!==undefined && (!Number.isInteger(args.max_results)||Number(args.max_results)<1||Number(args.max_results)>100)))) throw new TypeError('invalid Parallax workspace search request')
      if (input.tool==='git_readonly' && (Object.keys(args).some(key=>key!=='operation')
          || (args.operation!==undefined && !['status','diff','log','show'].includes(String(args.operation))))) throw new TypeError('invalid Parallax Git read request')
      return request('workspace/inspect',input)
    },
    inspectAgentRuntimeTool(input,control) {
      const allowed=new Set(['list_models','cost_estimate','routing_explain','mission_status_job','handoff_export','playbook_get','account_status','discover_models','mission_pause','mission_resume','mission_cancel','mission_claim','mission_release','mission_staged_proposals','mission_staged_proposals_discard','mission_staged_proposal_read','cli_mission_review_start','cli_mission_patch_start','cli_mission_patch_audit_start','cli_mission_patch_read','budget_reservations_list','mission_task_reconciliation_preview','mission_task_reconciliation_open','mission_task_reconciliation_decide','mission_task_reconciliation_redrive','mission_task_dlq_redrive_preview','mission_task_dlq_redrive','memory_erase_preview','memory_erase_confirm','memory_checkpoint','budget_system_reservations_list','budget_system_reconcile','budget_system_reconcile_decide','patch_validate_approve','patch_validate','patch_validate_status','patch_validate_cancel'])
      if (!input||!allowed.has(input.tool)||!input.arguments||typeof input.arguments!=='object'||Array.isArray(input.arguments)
          ||Object.keys(input.arguments).length>(input.tool==='memory_checkpoint'?19:['mission_task_reconciliation_decide','mission_task_reconciliation_redrive','mission_task_dlq_redrive'].includes(input.tool)?14:12)) throw new TypeError('invalid Parallax runtime inspection request')
      const allowedKeys=input.tool==='cli_mission_patch_audit_start'?new Set(['project_id','mission_id','source_mission_id','source_sha256','goal','cli_id']):['cli_mission_review_start','cli_mission_patch_start'].includes(input.tool)?new Set(['project_id','mission_id','goal','prompt','evidence_paths','cli_id','acceptance_criteria','idempotency_key','lease_token'])
        :input.tool==='cli_mission_patch_read'?new Set(['mission_id','task_id'])
        :input.tool==='list_models'?new Set([])
        :input.tool==='cost_estimate'
        ? new Set(['tool','prompt','prompt_chars','models','roles','max_agents','synthesis','task_type'])
        : input.tool==='routing_explain'
          ? new Set(['task_type','role','target','prompt','goal','complexity_signals'])
          : input.tool==='mission_status_job'?new Set(['job_id','project_id','mission_id'])
            : input.tool==='handoff_export'?new Set(['project_id','mission_id'])
              : input.tool==='playbook_get'?new Set(['name','arguments'])
                : input.tool==='account_status'?new Set(['refresh'])
                  : input.tool==='discover_models'?new Set(['provider','refresh','cache_only'])
                    :input.tool==='mission_claim'?new Set(['mission_id','identity','lease_ms','lease_token'])
                      :input.tool==='mission_release'?new Set(['mission_id','token'])
                        :input.tool==='mission_staged_proposals'?new Set(['mission_id'])
                          :input.tool==='mission_staged_proposals_discard'?new Set(['mission_id','expected_digest'])
                            :input.tool==='mission_staged_proposal_read'?new Set(['mission_id','task_id','path','part'])
                              :input.tool==='budget_reservations_list'?new Set(['limit','offset'])
                                :input.tool==='mission_task_reconciliation_preview'?new Set(['mission_id','task_id','task_attempt_id','task_generation','plan_hash','expected_sequence'])
                                  :input.tool==='mission_task_reconciliation_open'?new Set(['mission_id','action_id','task_id','task_attempt_id','task_generation','plan_hash','expected_sequence','expected_call_set_digest','reason','evidence_kind','evidence_digest'])
                                    :input.tool==='mission_task_reconciliation_decide'?new Set(['mission_id','action_id','resolves_action_id','expected_open_digest','decision','task_id','task_attempt_id','task_generation','plan_hash','expected_sequence','expected_call_set_digest','reason','evidence_kind','evidence_digest'])
                                      :input.tool==='mission_task_reconciliation_redrive'?new Set(['mission_id','action_id','resolves_terminal_action_id','expected_terminal_digest','task_id','task_attempt_id','task_generation','plan_hash','expected_sequence','expected_call_set_digest','nodes','reason','evidence_kind','evidence_digest'])
                                        :input.tool==='mission_task_dlq_redrive'?new Set(['mission_id','action_id','expected_task_digest','task_id','task_attempt_id','task_generation','plan_hash','expected_sequence','expected_call_set_digest','nodes','reason','evidence_kind','evidence_digest'])
                                  :input.tool==='mission_task_dlq_redrive_preview'?new Set(['mission_id','task_id','task_attempt_id','task_generation','plan_hash','expected_sequence','nodes'])
                                    :input.tool==='memory_erase_preview'?new Set(['mission_id'])
                                      :input.tool==='memory_erase_confirm'?new Set(['mission_id','challenge'])
                                        :input.tool==='memory_checkpoint'?new Set(['mission_id','lease_token','next_action','status','summary','goal','acceptance_criteria','decisions','invariants','completed_tasks','active_tasks','blocked_tasks','next_tasks','known_failures','files_read','files_changed','artifacts','tests','merge'])
                                      :input.tool==='budget_system_reservations_list'?new Set(['limit','offset'])
                                        :input.tool==='budget_system_reconcile'?new Set(['action_id','attempt_id','provider_call_id','reservation_id','expected_event_digest','evidence_kind','evidence_digest'])
              :input.tool==='budget_system_reconcile_decide'?new Set(['action_id','resolves_action_id','attempt_id','provider_call_id','reservation_id','expected_event_digest','expected_open_digest','decision','evidence_kind','evidence_digest','usage'])
                :input.tool==='patch_validate_approve'?new Set(['patch','command','timeout_ms'])
                  :input.tool==='patch_validate'?new Set(['patch','command','timeout_ms','approval_token'])
                    :input.tool==='patch_validate_status'||input.tool==='patch_validate_cancel'?new Set(['project_id','job_id'])
                                  :new Set(['job_id','lease_token'])
      if(Object.keys(input.arguments).some(key=>!allowedKeys.has(key))) throw new TypeError('invalid Parallax runtime inspection arguments')
      if(input.tool==='cli_mission_patch_audit_start') {
        const a=input.arguments
        if(typeof a.project_id!=='string'||!PROJECT_ID.test(a.project_id)||typeof a.mission_id!=='string'||!MISSION_ID.test(a.mission_id)
          ||typeof a.source_mission_id!=='string'||!MISSION_ID.test(a.source_mission_id)||a.mission_id===a.source_mission_id
          ||typeof a.source_sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.source_sha256)
          ||typeof a.goal!=='string'||!a.goal.trim()||a.goal.length>8000||a.goal.includes('\0')
          ||typeof a.cli_id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(a.cli_id)) throw new TypeError('invalid Parallax CLI patch audit request')
      }
      if(['cli_mission_review_start','cli_mission_patch_start'].includes(input.tool)) {
        const args=input.arguments
        const validIdempotency=args.idempotency_key===undefined||(typeof args.idempotency_key==='string'&&/^[A-Za-z0-9._:-]{8,128}$/.test(args.idempotency_key))
        const validLease=args.lease_token===undefined||(typeof args.lease_token==='string'&&args.lease_token.length>=1&&args.lease_token.length<=512)
        const validCriteria=args.acceptance_criteria===undefined||(Array.isArray(args.acceptance_criteria)&&args.acceptance_criteria.length<=30
          &&args.acceptance_criteria.every(item=>typeof item==='string'&&item.trim().length>0&&item.length<=2000&&!item.includes('\0')))
        if(typeof args.project_id!=='string'||!PROJECT_ID.test(args.project_id)
            ||typeof args.mission_id!=='string'||!MISSION_ID.test(args.mission_id)
            ||typeof args.goal!=='string'||!args.goal.trim()||args.goal.length>8000||args.goal.includes('\0')
            ||typeof args.prompt!=='string'||!args.prompt.trim()||args.prompt.length>32000||args.prompt.includes('\0')
            ||typeof args.cli_id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(args.cli_id)
            ||!validIdempotency||!validLease||!validCriteria||(args.evidence_paths!==undefined&&(!Array.isArray(args.evidence_paths)||args.evidence_paths.length>5||args.evidence_paths.some(item=>typeof item!=='string'||item.length<1||item.length>4096)))) throw new TypeError(input.tool==='cli_mission_review_start'?'invalid Parallax CLI review request':'invalid Parallax CLI patch request')
      }
      if(input.tool==='cli_mission_patch_read'&&(typeof input.arguments.mission_id!=='string'||!MISSION_ID.test(input.arguments.mission_id)
          ||input.arguments.task_id!=='cli-patch')) throw new TypeError('invalid Parallax CLI patch read request')
      if(['mission_claim','mission_release','mission_staged_proposals','mission_staged_proposals_discard','mission_staged_proposal_read','mission_task_reconciliation_redrive','mission_task_dlq_redrive','memory_erase_preview','memory_erase_confirm','memory_checkpoint'].includes(input.tool)
          && (typeof input.arguments.mission_id!=='string'||!MISSION_ID.test(input.arguments.mission_id))) throw new TypeError('invalid Parallax runtime mission request')
      if(input.tool==='mission_staged_proposals_discard'&&(typeof input.arguments.expected_digest!=='string'||!/^[a-f0-9]{64}$/.test(input.arguments.expected_digest))) throw new TypeError('invalid Parallax staged proposal discard request')
      if(input.tool==='mission_staged_proposal_read'&&(typeof input.arguments.task_id!=='string'||!MISSION_ID.test(input.arguments.task_id)
          ||typeof input.arguments.path!=='string'||input.arguments.path.length<1||input.arguments.path.length>4096||input.arguments.path.includes('\\')
          ||input.arguments.path.includes('\0')||input.arguments.path.startsWith('/')||/^[A-Za-z]:/.test(input.arguments.path)
          ||input.arguments.path.split('/').some(part=>!part||part==='.'||part==='..')||!['base','proposal'].includes(String(input.arguments.part)))) throw new TypeError('invalid Parallax staged proposal file request')
      if(input.tool==='memory_erase_confirm'&&(typeof input.arguments.challenge!=='string'||input.arguments.challenge.length<32||input.arguments.challenge.length>128)) throw new TypeError('invalid Parallax memory erasure challenge')
      if((input.tool==='patch_validate_approve'||input.tool==='patch_validate')&&(typeof input.arguments.patch!=='string'||input.arguments.patch.length>1_000_000
          ||typeof input.arguments.command!=='string'||input.arguments.command.length<1||input.arguments.command.length>500||/[\0\r\n]/.test(input.arguments.command)
          ||(input.arguments.timeout_ms!==undefined&&(!Number.isInteger(input.arguments.timeout_ms)||Number(input.arguments.timeout_ms)<5000||Number(input.arguments.timeout_ms)>1800000)))) throw new TypeError('invalid Parallax patch validation approval request')
      if(input.tool==='patch_validate'&&(typeof input.arguments.approval_token!=='string'||input.arguments.approval_token.length<32||input.arguments.approval_token.length>128)) throw new TypeError('invalid Parallax patch validation execution request')
      if(['patch_validate_status','patch_validate_cancel'].includes(input.tool)&&(typeof input.arguments.project_id!=='string'||!PROJECT_ID.test(input.arguments.project_id)
          ||typeof input.arguments.job_id!=='string'||!/^job-[0-9a-f-]{36}$/i.test(input.arguments.job_id))) throw new TypeError('invalid Parallax patch validation job request')
      if(['mission_task_reconciliation_redrive','mission_task_dlq_redrive'].includes(input.tool)) {
        const args=input.arguments
        const digests=input.tool==='mission_task_reconciliation_redrive'?['expected_terminal_digest','expected_call_set_digest','evidence_digest']:['expected_task_digest','expected_call_set_digest','evidence_digest']
        const ids=input.tool==='mission_task_reconciliation_redrive'?['action_id','resolves_terminal_action_id','task_id']:['action_id','task_id']
        if(ids.some(key=>typeof args[key]!=='string'||!MISSION_ID.test(String(args[key])))
            ||digests.some(key=>typeof args[key]!=='string'||!/^[a-f0-9]{64}$/.test(String(args[key])))
            ||typeof args.task_attempt_id!=='string'||!/^[a-f0-9-]{36}$/i.test(args.task_attempt_id)
            ||!Number.isInteger(args.task_generation)||Number(args.task_generation)<1
            ||typeof args.plan_hash!=='string'||!/^[a-f0-9]{64}$/.test(args.plan_hash)
            ||!Number.isInteger(args.expected_sequence)||Number(args.expected_sequence)<0
            ||!Array.isArray(args.nodes)||args.nodes.length<1||args.nodes.length>30
            ||typeof args.reason!=='string'||!args.reason.trim()||args.reason.length>1000
            ||typeof args.evidence_kind!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(args.evidence_kind)) throw new TypeError('invalid Parallax mission redrive request')
      }
      return request('runtime/inspect',input,control?.signal,input.tool==='patch_validate_approve'?300_000:10_000)
    },
    executeConsentedBillableTool(input,control) {
      if (!input || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !['delegate','consensus','swarm_run'].includes(input.tool)
          || !input.arguments || typeof input.arguments!=='object' || Array.isArray(input.arguments)) throw new TypeError('invalid Parallax consented runtime dispatch request')
      return request('runtime/execute-consented',input,control?.signal,600_000)
    },
    startOriginalMission(input,control) {
      if (!input || !input.request || typeof input.request!=='object' || Array.isArray(input.request)
          || !input.policy || typeof input.policy!=='object' || Array.isArray(input.policy)) throw new TypeError('invalid original mission request')
      return request('missions/start-original',input,control?.signal,MISSION_CONSENT_TIMEOUT_MS)
    },
    startProviderMission(input,control) {
      if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !input.request || typeof input.request!=='object' || Array.isArray(input.request)) throw new TypeError('invalid Parallax provider mission request')
      return request('missions/start-provider',input,control?.signal,MISSION_CONSENT_TIMEOUT_MS)
    },
    startAcpMission(input,control) {
      const routingMode=input.routing_mode ?? 'manual'
      const manualValid=routingMode==='manual' && typeof input.executor_profile_id==='string'
        && /^parallax-acp-[a-f0-9]{32}$/.test(input.executor_profile_id)
        && typeof input.reviewer_profile_id==='string' && /^parallax-acp-[a-f0-9]{32}$/.test(input.reviewer_profile_id)
        && input.executor_profile_id!==input.reviewer_profile_id && input.candidate_profile_ids===undefined
      const adaptiveValid=routingMode==='adaptive' && input.executor_profile_id===undefined && input.reviewer_profile_id===undefined
        && Array.isArray(input.candidate_profile_ids) && input.candidate_profile_ids.length>=2 && input.candidate_profile_ids.length<=64
        && input.candidate_profile_ids.every(id=>typeof id==='string'&&/^parallax-acp-[a-f0-9]{32}$/.test(id))
        && new Set(input.candidate_profile_ids).size===input.candidate_profile_ids.length
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
          || !PROJECT_ID.test(input.project_id) || typeof input.goal!=='string' || !input.goal.trim() || input.goal.length>8000
          || (input.task_type!==undefined && (!MISSION_TASK_TYPES.includes(input.task_type as MissionTaskType) || (input.task_type as string)==='review'))
          || Object.keys(input).some(key=>!['request_id','project_id','goal','task_type','acceptance_criteria','routing_mode','executor_profile_id','reviewer_profile_id','candidate_profile_ids'].includes(key))
          || (!manualValid&&!adaptiveValid)
          || (input.acceptance_criteria!==undefined && (!Array.isArray(input.acceptance_criteria)||input.acceptance_criteria.length>10
            || input.acceptance_criteria.some(item=>typeof item!=='string'||!item.trim()||item.length>2000)))) throw new TypeError('invalid Parallax ACP mission request')
      return request('missions/start-acp',input,control?.signal,MISSION_CONSENT_TIMEOUT_MS)
    },
  }
}

function validateMissionAction(input: {project_id:string;mission_id:string}): void {
  if (!PROJECT_ID.test(input.project_id) || !MISSION_ID.test(input.mission_id)) throw new TypeError('invalid Parallax mission action request')
}

function validateProviderOAuthRequest(input:{request_id:string;provider_name:string}):void {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
      || typeof input.provider_name!=='string' || !input.provider_name.trim() || input.provider_name.length>100 || /[\0\r\n]/.test(input.provider_name)) throw new TypeError('invalid Parallax provider OAuth request')
}
