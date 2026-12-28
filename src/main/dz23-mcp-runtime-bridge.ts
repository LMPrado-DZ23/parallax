import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, resolve } from 'node:path'
import { sanitizeExternal } from '../shared/redact'
import { reviewAnalysisInput, type ReviewAnalysisInput, reviewSynthesisInput, type ReviewSynthesisInput } from '../shared/review-synthesis'
import { providerResultSaveInput, type ProviderResultSaveInput } from '../shared/provider-result-save'
import { publicStoredResultList } from './provider-bridge-argument-policy'

const MAX_REQUEST_BYTES = 64 * 1024
const MAX_RUNTIME_INSPECT_BYTES = 1_100_000
// JSON escaping can expand a 256 KiB result to six bytes per character.
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_IN_FLIGHT = 8
const PROJECT_ID = /^parallax-[a-f0-9]{32}$/
const MISSION_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const REQUEST_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
type RequestControl = {signal:AbortSignal}

export interface Dz23McpRuntimeBridgeOptions {
  dataDir: string
  history?: {
    requestAccess(id: string, signal?: AbortSignal): Promise<{ status: 'cancelled' } | { status: 'granted'; capability: string }>
    read(capability: string, id: string): Promise<unknown>
    revoke(capability: string): boolean
  }
  listProjects(): Promise<unknown>
  initializeProject?(input:{project_id:string;workspace?:string;repository?:string;branch?:string},control:RequestControl):Promise<unknown>
  listCliInventory(): Promise<unknown>
  listAcpProfiles(): Promise<unknown>
  providerInventory(): Promise<unknown>
  analyzeFindings?(input:ReviewAnalysisInput,control:RequestControl):Promise<unknown>
  synthesizeReviews?(input:ReviewSynthesisInput,control:RequestControl):Promise<unknown>
  listDesktopTargets(): Promise<unknown>
  changeDesktopTarget(input:{request_id:string;target_id:'claude_code'|'claude_desktop'|'codex';action:'connect'|'disconnect'},control:RequestControl):Promise<unknown>
  resultsPolicy?():Promise<unknown>
  listStoredResults?(input:{request_id:string},control:RequestControl):Promise<unknown>
  exportStoredResult?(input:{request_id:string;result_id:string},control:RequestControl):Promise<unknown>
  readStoredResult?(input:{request_id:string;result_id:string},control:RequestControl):Promise<unknown>
  saveStoredResult?(input:ProviderResultSaveInput,control:RequestControl):Promise<unknown>
  deleteStoredResult?(input:{request_id:string;result_id:string},control:RequestControl):Promise<unknown>
  setResultsPolicy?(input:{request_id:string;enabled:boolean},control:RequestControl):Promise<unknown>
  routingStatus?():Promise<unknown>
  setRoutingPolicy?(input:{request_id:string;allow_fallback:boolean;max_attempts:number},control:RequestControl):Promise<unknown>
  providerCatalog():Promise<unknown>
  providerGatewayStatus():Promise<unknown>
  verifyModel?(input:Record<string,unknown>,control:RequestControl):Promise<unknown>
  healthCheck?(input:Record<string,unknown>,control:RequestControl):Promise<unknown>
  beginProviderOAuth(input:{request_id:string;provider_name:string},control:RequestControl): Promise<unknown>
  cancelProviderOAuth(input:{request_id:string;provider_name:string},control:RequestControl): Promise<unknown>
  listMissions(input: {project_id:string; limit:number; cursor?:string}): Promise<unknown>
  missionStatus(input: {project_id:string; mission_id:string}): Promise<unknown>
  startOriginalMission?(input:{request:unknown;policy:unknown},control:RequestControl):Promise<unknown>
  startProviderMission?(input: {request_id:string; request:unknown},control:RequestControl): Promise<unknown>
  startAcpMission(input: unknown,control:RequestControl): Promise<unknown>
  pauseMission(input: {project_id:string;mission_id:string},control:RequestControl): Promise<unknown>
  resumeMission(input: {project_id:string;mission_id:string},control:RequestControl): Promise<unknown>
  cancelMission(input: {project_id:string;mission_id:string},control:RequestControl): Promise<unknown>
  inspectAgentRuntimeTool?(input:{tool:'mission_list'|'list_models'|'cost_estimate'|'routing_explain'|'mission_status_job'|'handoff_export'|'playbook_get'|'account_status'|'discover_models'|'cli_mission_review_start'|'cli_mission_patch_start'|'cli_mission_patch_audit_start'|'cli_mission_patch_read'|'mission_pause'|'mission_resume'|'mission_cancel'|'mission_claim'|'mission_release'|'mission_staged_proposals'|'mission_staged_proposals_discard'|'mission_staged_proposal_read'|'budget_reservations_list'|'mission_task_reconciliation_preview'|'mission_task_reconciliation_open'|'mission_task_reconciliation_decide'|'mission_task_reconciliation_redrive'|'mission_task_dlq_redrive_preview'|'mission_task_dlq_redrive'|'memory_erase_preview'|'memory_erase_confirm'|'memory_checkpoint'|'budget_system_reservations_list'|'budget_system_reconcile'|'budget_system_reconcile_decide'|'patch_validate_approve'|'patch_validate'|'patch_validate_status'|'patch_validate_cancel';arguments:Record<string,unknown>},control:RequestControl):Promise<unknown>
  executeConsentedBillableTool?(input:{request_id:string;tool:'delegate'|'consensus'|'swarm_run';arguments:Record<string,unknown>},control:RequestControl):Promise<unknown>
  inspectProject?(projectId:string): Promise<unknown>
  inspectWorkspace?(input: {project_id:string;tool:'workspace_read'|'workspace_search'|'git_readonly';arguments:Record<string,unknown>}): Promise<unknown>
}

function send(res: ServerResponse, status: number, value: unknown): void {
  if (res.destroyed || res.writableEnded) return
  let body: string
  try { body = JSON.stringify(value) } catch { body = '{"error":"invalid_response"}' }
  if (Buffer.byteLength(body) > MAX_RESPONSE_BYTES) {
    status = 502
    body = '{"error":"response_too_large"}'
  }
  res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','connection':'close',
    'x-content-type-options':'nosniff'})
  res.end(body)
}

function loopback(req: IncomingMessage): boolean {
  return req.socket.remoteAddress === '127.0.0.1' || req.socket.remoteAddress === '::ffff:127.0.0.1'
}

function tokenMatches(header: string | undefined, expected: string): boolean {
  if (!header || !header.startsWith('Bearer ')) return false
  const actual = Buffer.from(header.slice(7), 'utf8')
  const wanted = Buffer.from(expected, 'utf8')
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
}

async function readJson(req: IncomingMessage, maxBytes = MAX_REQUEST_BYTES): Promise<Record<string, unknown> | null> {
  if (req.headers['content-type']?.split(';',1)[0]?.trim().toLowerCase() !== 'application/json') return null
  const chunks: Buffer[] = []
  let length = 0
  for await (const part of req) {
    const bytes = Buffer.from(part)
    length += bytes.byteLength
    if (length > maxBytes) throw Object.assign(new Error('request too large'), {status:413})
    chunks.push(bytes)
  }
  let value: unknown
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return null }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : null
}

function validateProjects(value: unknown): Array<{project_id:string;name:string;available:boolean}> {
  if (!Array.isArray(value) || value.length > 256) throw new Error('project list is invalid')
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('project list is invalid')
    const project = item as Record<string,unknown>
    if (typeof project.project_id !== 'string' || !PROJECT_ID.test(project.project_id)
        || typeof project.name !== 'string' || !project.name || project.name.length > 255 || /[\0\r\n]/.test(project.name)
        || typeof project.available !== 'boolean') throw new Error('project list is invalid')
    return {project_id:project.project_id,name:sanitizeExternal(project.name,255),available:project.available}
  })
}

function validateAcpProfiles(value: unknown): Array<{id:string;version:string}> {
  if (!Array.isArray(value) || value.length>128) throw new Error('ACP profile list is invalid')
  return value.map(candidate=>{
    if (!candidate || typeof candidate!=='object' || Array.isArray(candidate)) throw new Error('ACP profile list is invalid')
    const item=candidate as Record<string,unknown>
    if (typeof item.id!=='string' || !/^parallax-acp-[a-f0-9]{32}$/.test(item.id)
        || typeof item.version!=='string' || !item.version || item.version.length>128) throw new Error('ACP profile list is invalid')
    return {id:item.id,version:sanitizeExternal(item.version,128)}
  })
}

function publicProviderInventory(value: unknown): Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('provider inventory is invalid')
  const state=value as Record<string,unknown>
  if (state.ok!==true || !Array.isArray(state.providers) || state.providers.length>256
      || !Array.isArray(state.models) || state.models.length>10000 || !Number.isSafeInteger(state.model_count)
      || Number(state.model_count)!==state.models.length || (state.active_model!==null && typeof state.active_model!=='string')) throw new Error('provider inventory is invalid')
  const providers=state.providers.map(candidate=>{
    if (!candidate || typeof candidate!=='object' || Array.isArray(candidate)) throw new Error('provider inventory is invalid')
    const item=candidate as Record<string,unknown>
    if (typeof item.name!=='string' || !item.name.trim() || item.name.length>100 || typeof item.auth_type!=='string'
        || !['api_key','cookie','oauth'].includes(item.auth_type) || typeof item.protocol!=='string' || !item.protocol || item.protocol.length>64
        || !Array.isArray(item.models) || item.models.length>256 || !item.auth || typeof item.auth!=='object' || Array.isArray(item.auth)) throw new Error('provider inventory is invalid')
    const auth=item.auth as Record<string,unknown>
    const status=item.auth_type==='oauth'
      ? (typeof auth.connected==='boolean'?{connected:auth.connected}:null)
      : (typeof auth.has_key==='boolean'?{credential_configured:auth.has_key}:typeof auth.has_cookie==='boolean'?{credential_configured:auth.has_cookie}:null)
    if (!status) throw new Error('provider inventory is invalid')
    const models=item.models.map(model=>{
      if (!model || typeof model!=='object' || Array.isArray(model)) throw new Error('provider inventory is invalid')
      const entry=model as Record<string,unknown>
      if (typeof entry.id!=='string' || !entry.id || entry.id.length>256 || typeof entry.label!=='string' || !entry.label || entry.label.length>256) throw new Error('provider inventory is invalid')
      return {id:sanitizeExternal(entry.id,256),label:sanitizeExternal(entry.label,256)}
    })
    return {name:sanitizeExternal(item.name,100),auth_type:item.auth_type,protocol:sanitizeExternal(item.protocol,64),auth_status:status,models}
  })
  const models=state.models.map(candidate=>{
    if (!candidate || typeof candidate!=='object' || Array.isArray(candidate)) throw new Error('provider inventory is invalid')
    const item=candidate as Record<string,unknown>
    if (typeof item.value!=='string' || !item.value || item.value.length>400 || typeof item.label!=='string' || !item.label || item.label.length>400) throw new Error('provider inventory is invalid')
    return {value:sanitizeExternal(item.value,400),label:sanitizeExternal(item.label,400)}
  })
  const active=typeof state.active_model==='string'&&state.active_model?sanitizeExternal(state.active_model,400):null
  return {providers,models,active_model:active,active_model_available:active===null||models.some(model=>model.value===active),model_count:models.length}
}

function publicDesktopTargets(value:unknown):Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('desktop target inventory is invalid')
  const result=value as Record<string,unknown>
  if (result.ok!==true || !Array.isArray(result.targets) || result.targets.length!==3) throw new Error('desktop target inventory is invalid')
  const allowed=new Set(['claude_code','claude_desktop','codex'])
  const seen=new Set<string>()
  const targets=result.targets.map(candidate=>{
    if (!candidate || typeof candidate!=='object' || Array.isArray(candidate)) throw new Error('desktop target inventory is invalid')
    const item=candidate as Record<string,unknown>
    if (typeof item.id!=='string' || !allowed.has(item.id) || seen.has(item.id)
        || typeof item.name!=='string' || !item.name || item.name.length>100
        || typeof item.desc!=='string' || item.desc.length>200
        || typeof item.protocol!=='string' || !['anthropic','openai'].includes(item.protocol)
        || typeof item.connected!=='boolean' || typeof item.gateway_running!=='boolean'
        || (item.installed!==undefined && typeof item.installed!=='boolean')
        || (item.profile_found!==undefined && typeof item.profile_found!=='boolean')) throw new Error('desktop target inventory is invalid')
    seen.add(item.id)
    return {id:item.id,name:sanitizeExternal(item.name,100),description:sanitizeExternal(item.desc,200),protocol:item.protocol,
      installed:typeof item.installed==='boolean'?item.installed:null,connected:item.connected,gateway_running:item.gateway_running,
      ...(typeof item.profile_found==='boolean'?{profile_found:item.profile_found}:{})}
  })
  return {targets}
}

function publicDesktopTargetAction(value:unknown,input:{request_id:string;target_id:'claude_code'|'claude_desktop'|'codex';action:'connect'|'disconnect'}):Record<string,unknown> {
  if (!value||typeof value!=='object'||Array.isArray(value)) throw new Error('desktop target action result is invalid')
  const result=value as Record<string,unknown>
  const statuses=['connected','disconnected','already_connected','already_disconnected','not_installed','cancelled','busy','failed','unconfirmed']
  if (!statuses.includes(String(result.status))||result.request_id!==input.request_id||result.target_id!==input.target_id||result.action!==input.action) throw new Error('desktop target action result is invalid')
  return {status:result.status,request_id:input.request_id,target_id:input.target_id,action:input.action}
}

function publicAccountStatus(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('account status is invalid')
  const state=value as Record<string,unknown>
  if(Object.keys(state).some(key=>!['accounts','discovered','selection','gateways','order','note'].includes(key))
      ||!Array.isArray(state.accounts)||state.accounts.length>64||!Array.isArray(state.discovered)||!Array.isArray(state.gateways)||state.gateways.length>32
      ||typeof state.selection!=='string'||state.selection.length>256||typeof state.order!=='string'||typeof state.note!=='string') throw new Error('account status is invalid')
  const accounts=state.accounts.map(candidate=>{
    if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)) throw new Error('account status is invalid')
    const item=candidate as Record<string,unknown>
    if(Object.keys(item).some(key=>!['provider','label','installed','logged_in','method','policy_blocked','login','verified_text_response_adapter','selected','tier','credential_configured','credential_verified'].includes(key))
        ||typeof item.provider!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.provider)||typeof item.label!=='string'||!item.label||item.label.length>160
        ||typeof item.installed!=='boolean'||typeof item.logged_in!=='boolean'||typeof item.method!=='string'||item.method.length>160
        ||typeof item.policy_blocked!=='boolean'||typeof item.login!=='string'||item.login.length>500
        ||typeof item.verified_text_response_adapter!=='boolean'||typeof item.selected!=='boolean'
        ||(item.tier!==undefined&&(typeof item.tier!=='string'||item.tier.length>80))
        ||(item.credential_configured!==undefined&&typeof item.credential_configured!=='boolean')
        ||(item.credential_verified!==undefined&&typeof item.credential_verified!=='boolean')) throw new Error('account status is invalid')
    return {provider:sanitizeExternal(item.provider,64),label:sanitizeExternal(item.label,160),installed:item.installed,logged_in:item.logged_in,
      method:sanitizeExternal(item.method,160),policy_blocked:item.policy_blocked,login:sanitizeExternal(item.login,500),
      verified_text_response_adapter:item.verified_text_response_adapter,selected:item.selected,
      ...(typeof item.tier==='string'?{tier:sanitizeExternal(item.tier,80)}:{}),
      ...(typeof item.credential_configured==='boolean'?{credential_configured:item.credential_configured}:{}),
      ...(typeof item.credential_verified==='boolean'?{credential_verified:item.credential_verified}:{})}
  })
  const gateways=state.gateways.map(candidate=>{
    if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)) throw new Error('account status is invalid')
    const item=candidate as Record<string,unknown>
    if(Object.keys(item).some(key=>!['provider','configured','base_url','tier'].includes(key))
        ||typeof item.provider!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.provider)||typeof item.configured!=='boolean'
        ||(item.tier!==undefined&&(typeof item.tier!=='string'||item.tier.length>80))) throw new Error('account status is invalid')
    return {provider:sanitizeExternal(item.provider,64),configured:item.configured,...(typeof item.tier==='string'?{tier:sanitizeExternal(item.tier,80)}:{})}
  })
  return {accounts,discovered:validateCliInventory(state.discovered),selection:accounts.filter(item=>item.selected).map(item=>item.provider).join(',')||'off',gateways,
    order:sanitizeExternal(state.order,2000),note:sanitizeExternal(state.note,2000)}
}

function publicRoutingModels(value:unknown):unknown[] {
  if (!Array.isArray(value)||value.length>500) throw new Error('Invalid routing model inventory')
  return value.map(row=>{
    if (!row||typeof row!=='object'||Array.isArray(row)) throw new Error('Invalid routing model inventory')
    const item=row as Record<string,unknown>
    const validText=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\0\r\n]/.test(v)
    if (!validText(item.provider)||!validText(item.model)||typeof item.enabled!=='boolean'
        ||typeof item.inference_verified!=='boolean'||!validText(item.tier)||!validText(item.location))
      throw new Error('Invalid routing model inventory')
    return {provider:item.provider,model:item.model,tier:item.tier,enabled:item.enabled,location:item.location,
      inference_verified:item.inference_verified}
  })
}

function publicModelDiscovery(value:unknown):unknown[] {
  if(!Array.isArray(value)||value.length>64) throw new Error('model discovery result is invalid')
  return value.map(candidate=>{
    if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)) throw new Error('model discovery result is invalid')
    const item=candidate as Record<string,unknown>
    if(Object.keys(item).some(key=>!['provider','base_url','ok','models','count','kind','error','http_status','cached_at'].includes(key))
        ||typeof item.provider!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.provider)
        ||typeof item.ok!=='boolean'||!Array.isArray(item.models)||item.models.length>500
        ||item.models.some(model=>{const id=model&&typeof model==='object'&&!Array.isArray(model)?(model as Record<string,unknown>).id:undefined
          return typeof id!=='string'||id.length>256||/[\0\r\n]/.test(id)})
        ||!Number.isInteger(item.count)||item.count!==item.models.length
        ||(item.kind!==undefined&&(typeof item.kind!=='string'||item.kind.length>80))
        ||(item.cached_at!==undefined&&(typeof item.cached_at!=='string'||item.cached_at.length>64))) throw new Error('model discovery result is invalid')
    const models=(item.models as Record<string,unknown>[]).map(model=>({id:model.id,...(typeof model.owned_by==='string'&&model.owned_by.length<=160?{owned_by:sanitizeExternal(model.owned_by,160)}:{})}))
    return {provider:item.provider,ok:item.ok,models,count:item.count,
      ...(typeof item.kind==='string'?{kind:item.kind}:{}),...(typeof item.cached_at==='string'?{cached_at:item.cached_at}:{})}
  })
}

function publicMissionJobCancel(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('mission cancel result is invalid')
  const result=value as Record<string,unknown>
  if(Object.keys(result).some(key=>!['job_id','status'].includes(key))
      ||typeof result.job_id!=='string'||result.job_id.length<1||result.job_id.length>128
      ||typeof result.status!=='string'||!/^[a-z][a-z0-9_]{0,79}$/.test(result.status)) throw new Error('mission cancel result is invalid')
  return {job_id:result.job_id,status:result.status}
}

function publicMissionJobPause(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('mission pause result is invalid')
  const result=value as Record<string,unknown>
  if(Object.keys(result).some(key=>!['job_id','status','pause_requested'].includes(key))
      ||typeof result.job_id!=='string'||result.job_id.length<1||result.job_id.length>128
      ||typeof result.status!=='string'||!/^[a-z][a-z0-9_]{0,79}$/.test(result.status)
      ||typeof result.pause_requested!=='boolean') throw new Error('mission pause result is invalid')
  return {job_id:result.job_id,status:result.status,pause_requested:result.pause_requested}
}

function publicMissionJobResume(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('mission resume result is invalid')
  const result=value as Record<string,unknown>
  if(result.status==='owner_declined'&&typeof result.job_id==='string'&&Object.keys(result).every(key=>['job_id','status'].includes(key)))
    return {job_id:result.job_id,status:'owner_declined'}
  if(Object.keys(result).some(key=>!['job_id','project_id','mission_id','status','job_status','max_iterations','lease_token'].includes(key))
      ||typeof result.job_id!=='string'||!/^job-[0-9a-f-]{36}$/i.test(result.job_id)
      ||typeof result.project_id!=='string'||result.project_id.length<1||result.project_id.length>128
      ||typeof result.mission_id!=='string'||result.mission_id.length<1||result.mission_id.length>128
      ||typeof result.status!=='string'||!['resumed','queued','running','paused','completed','awaiting_acceptance','failed','failed_safe','cancelled','deadline_exceeded','superseded'].includes(result.status)
      ||(result.job_status!==undefined&&(typeof result.job_status!=='string'||!/^(queued|running|paused|completed|awaiting_acceptance|failed|failed_safe|cancelled|deadline_exceeded|superseded)$/.test(result.job_status)))
      ||(result.lease_token!==undefined&&(typeof result.lease_token!=='string'||result.lease_token.length<16||result.lease_token.length>512))
      ||(result.status==='resumed'&&typeof result.lease_token!=='string'&&typeof result.job_status!=='string')
      ||(result.status!=='resumed'&&typeof result.lease_token!=='string')
      ||(result.max_iterations!==undefined&&(!Number.isInteger(result.max_iterations)||Number(result.max_iterations)<1||Number(result.max_iterations)>20)))
    throw new Error('mission resume result is invalid')
  // App-owned sessions keep their lease internal and return job_status; direct runtime jobs return
  // the new lease only after this explicitly owner-approved resume operation.
  return {job_id:result.job_id,project_id:result.project_id,mission_id:result.mission_id,status:result.status,
    ...(result.job_status===undefined?{}:{job_status:result.job_status}),...(result.max_iterations===undefined?{}:{max_iterations:result.max_iterations}),
    ...(result.lease_token===undefined?{}:{lease_token:result.lease_token})}
}

function publicProviderCatalog(value:unknown):Record<string,unknown> {
  if (!value||typeof value!=='object'||Array.isArray(value)) throw new Error('provider catalog is invalid')
  const result=value as Record<string,unknown>
  if (result.ok!==true||!Array.isArray(result.catalog)||result.catalog.length>256) throw new Error('provider catalog is invalid')
  const ids=new Set<string>()
  const providers=result.catalog.map(candidate=>{
    if (!candidate||typeof candidate!=='object'||Array.isArray(candidate)) throw new Error('provider catalog is invalid')
    const item=candidate as Record<string,unknown>
    if (typeof item.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.id)||ids.has(item.id)
        ||typeof item.label!=='string'||!item.label||item.label.length>160
        ||!['oauth','api_key','custom'].includes(String(item.kind))
        ||(item.protocol!==undefined&&!['chat','responses','anthropic'].includes(String(item.protocol)))
        ||(item.models!==undefined&&(typeof item.models!=='string'||item.models.length>32_768))) throw new Error('provider catalog is invalid')
    ids.add(item.id)
    const rawModels=typeof item.models==='string'?item.models:''
    const models=rawModels.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
      const [rawId,...rawLabel]=line.split('|')
      const id=rawId.trim(),label=(rawLabel.length?rawLabel.join('|'):rawId).trim()
      if (!id||id.length>300||!/^[A-Za-z0-9._:/-]+$/.test(id)||!label||label.length>300) throw new Error('provider catalog is invalid')
      return {id:sanitizeExternal(id,300),label:sanitizeExternal(label,300)}
    })
    if (models.length>256) throw new Error('provider catalog is invalid')
    return {id:item.id,label:sanitizeExternal(item.label,160),auth_mode:item.kind,
      protocol:typeof item.protocol==='string'?item.protocol:'chat',models}
  })
  return {providers}
}

function publicProviderGatewayStatus(value:unknown):Record<string,unknown> {
  if (!value||typeof value!=='object'||Array.isArray(value)) throw new Error('provider gateway status is invalid')
  const result=value as Record<string,unknown>
  if (result.ok!==true||typeof result.running!=='boolean'||!Number.isSafeInteger(result.requests)||Number(result.requests)<0
      ||!Number.isSafeInteger(result.errors)||Number(result.errors)<0||typeof result.avg_ms!=='number'||!Number.isFinite(result.avg_ms)||result.avg_ms<0
      ||!Number.isSafeInteger(result.uptime_s)||Number(result.uptime_s)<0) throw new Error('provider gateway status is invalid')
  return {running:result.running,requests:result.requests,errors:result.errors,average_latency_ms:result.avg_ms,uptime_seconds:result.uptime_s}
}

function publicResultsPolicy(value:unknown):{policy:{enabled:boolean;retention_days:number;max_bytes:number;max_item_bytes:number;encrypt:boolean}} {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Invalid results policy')
  const result=value as Record<string,unknown>
  if (result.ok!==true || typeof result.enabled!=='boolean' || !result.settings || typeof result.settings!=='object' || Array.isArray(result.settings)) throw new Error('Invalid results policy')
  const settings=result.settings as Record<string,unknown>
  if (settings.enabled!==result.enabled || typeof settings.encrypt!=='boolean'
      || ![settings.retention_days,settings.max_bytes,settings.max_item_bytes].every(n=>Number.isSafeInteger(n)&&Number(n)>0)) throw new Error('Invalid results policy')
  return {policy:{enabled:result.enabled,retention_days:Number(settings.retention_days),max_bytes:Number(settings.max_bytes),
    max_item_bytes:Number(settings.max_item_bytes),encrypt:settings.encrypt}}
}

function publicRoutingPolicy(value:unknown):{policy:{allow_fallback:boolean;max_attempts:number}} {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Invalid routing policy response')
  const policy=(value as Record<string,unknown>).policy
  if (!policy || typeof policy!=='object' || Array.isArray(policy)) throw new Error('Invalid routing policy response')
  const item=policy as Record<string,unknown>
  if (typeof item.allow_fallback!=='boolean' || !Number.isInteger(item.max_attempts)
      || Number(item.max_attempts)<1 || Number(item.max_attempts)>5 || (!item.allow_fallback && item.max_attempts!==1)) throw new Error('Invalid routing policy response')
  return {policy:{allow_fallback:item.allow_fallback,max_attempts:Number(item.max_attempts)}}
}

function publicProviderOAuthResult(value:unknown, input:{request_id:string;provider_name:string}, action:'begin'|'cancel'):Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('OAuth result is invalid')
  const result=value as Record<string,unknown>
  const allowed=action==='begin'?['started','already_pending','already_connected','cancelled','not_pending']:['cancelled','cancel_not_confirmed','already_pending','already_connected','not_pending']
  if (!allowed.includes(String(result.status)) || result.provider_name!==input.provider_name
      || (result.request_id!==undefined && result.request_id!==input.request_id)
      || (result.source!==undefined && (typeof result.source!=='string' || !['codex','claude','gemini'].includes(result.source)))) throw new Error('OAuth result is invalid')
  if (result.status==='started' && typeof result.source!=='string') throw new Error('OAuth result is invalid')
  return {status:result.status,provider_name:sanitizeExternal(input.provider_name,100),request_id:input.request_id,
    ...(typeof result.source==='string'?{source:result.source}:{}),...(typeof result.cancelable==='boolean'?{cancelable:result.cancelable}:{})}
}

function validateCliInventory(value: unknown): Array<Record<string,unknown>> {
  if (!Array.isArray(value) || value.length > 128) throw new Error('CLI inventory is invalid')
  const ids = new Set<string>()
  return value.map(candidate => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('CLI inventory is invalid')
    const item = candidate as Record<string,unknown>
    const validVersion = item.version === null || (typeof item.version === 'string' && item.version.length <= 128 && /^\d+\.\d+(?:\.\d+)?(?:[-.][0-9A-Za-z]+)?$/.test(item.version))
    const validDesktopId = item.desktop_id === null || (typeof item.desktop_id === 'string' && item.desktop_id.length <= 64 && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(item.desktop_id))
    if (typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(item.id)
        || ids.has(item.id)
        || !validDesktopId || !validVersion
        || !['not_applicable','not_checked','not_detected','not_reported','reported'].includes(String(item.version_state))
        || (item.desktop_id === null && item.version_state !== 'not_applicable')
        || (item.version_state === 'reported') !== (typeof item.version === 'string')
        || (item.version_state === 'not_detected' && (item.installed !== false || item.desktop_id === null))
        || (item.version_state === 'not_reported' && (item.installed !== true || item.desktop_id === null))
        || (item.version_state === 'not_checked' && (item.desktop_id === null || item.installed !== true))
        || !Array.isArray(item.aliases) || item.aliases.length < 1 || item.aliases.length > 16
        || item.aliases.some(alias => typeof alias !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(alias))
        || typeof item.label !== 'string' || !item.label || item.label.length > 128
        || typeof item.category !== 'string' || !item.category || item.category.length > 64
        || typeof item.installed !== 'boolean' || typeof item.text_response_adapter !== 'boolean'
        || typeof item.agent_task_adapter !== 'boolean' || !Array.isArray(item.matches) || item.matches.length > 16
        || item.matches.some(match => !match || typeof match !== 'object' || Array.isArray(match)
          || typeof (match as Record<string,unknown>).alias !== 'string'
          || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String((match as Record<string,unknown>).alias))
          || !Array.isArray(item.aliases) || !item.aliases.includes((match as Record<string,unknown>).alias)
          || typeof (match as Record<string,unknown>).executable !== 'string'
          || String((match as Record<string,unknown>).executable).length > 128
          || !String((match as Record<string,unknown>).executable) || /[\\/\0\r\n]/.test(String((match as Record<string,unknown>).executable)))
        || !['text_response_only','discovery_only'].includes(String(item.capability))
        || typeof item.status !== 'string' || item.status.length > 160
        || item.authentication_state !== 'not_checked'
        || item.task_adapter_state !== 'unavailable'
        || item.verification_state !== 'not_run'
        || !['install_cli_then_refresh','desktop_cli_version_scan_required','check_cli_version_output','text_response_only_task_adapter_unavailable','task_adapter_and_policy_verification_required'].includes(String(item.next_check))
        || item.installed !== (item.matches.length > 0)
        || item.text_response_adapter !== (item.capability === 'text_response_only')
        || item.next_check !== (!item.installed ? 'install_cli_then_refresh' : item.version_state === 'not_checked'
          ? 'desktop_cli_version_scan_required' : item.version_state === 'not_reported'
            ? 'check_cli_version_output' : item.text_response_adapter
          ? 'text_response_only_task_adapter_unavailable' : 'task_adapter_and_policy_verification_required')
        || item.status !== (!item.installed ? 'cli_not_detected' : item.text_response_adapter
          ? 'text_response_adapter_only' : 'cli_detected_task_execution_unavailable')) throw new Error('CLI inventory is invalid')
    if (item.agent_task_adapter) throw new Error('unverified CLI execution capability')
    ids.add(item.id)
    return {id:item.id,desktop_id:item.desktop_id,version:item.version,version_state:item.version_state,
      label:sanitizeExternal(item.label,128),category:sanitizeExternal(item.category,64),
      installed:item.installed, text_response_adapter:item.text_response_adapter,agent_task_adapter:false,
      aliases:item.aliases.map(alias => sanitizeExternal(alias as string,64)),
      matches:item.matches.map(match => { const entry=match as Record<string,unknown>; return {alias:sanitizeExternal(entry.alias as string,64),executable:sanitizeExternal(entry.executable as string,128)} }),capability:item.capability,
      authentication_state:item.authentication_state,task_adapter_state:item.task_adapter_state,verification_state:item.verification_state,next_check:item.next_check,
      status:sanitizeExternal(item.status,160)}
  })
}

function publicMissionList(value: unknown, projectId: string): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('mission list is invalid')
  const result = value as Record<string,unknown>
  if (!Array.isArray(result.missions) || result.missions.length > 200 || !Number.isSafeInteger(result.total)
      || Number(result.total)<result.missions.length || Number(result.total)>1_000_000
      || (result.next_cursor !== undefined && (typeof result.next_cursor !== 'string' || !/^\d{1,16}$/.test(result.next_cursor)))) {
    throw new Error('mission list is invalid')
  }
  const missions=result.missions.map(candidate=>{
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('mission list is invalid')
    const item=candidate as Record<string,unknown>
    if (item.project_id!==projectId || typeof item.mission_id!=='string' || !MISSION_ID.test(item.mission_id)
        || typeof item.status!=='string' || item.status.length>80 || typeof item.goal!=='string' || item.goal.length>20_000
        || typeof item.next_action!=='string' || item.next_action.length>20_000
        || (item.updated_at!==undefined && typeof item.updated_at!=='string')) throw new Error('mission list is invalid')
    return {project_id:projectId,mission_id:item.mission_id,status:item.status,
      goal:sanitizeExternal(item.goal,2000),next_action:sanitizeExternal(item.next_action,2000),
      ...(typeof item.updated_at==='string'?{updated_at:item.updated_at}:{})}
  })
  return {missions,total:result.total,...(typeof result.next_cursor==='string'?{next_cursor:result.next_cursor}:{})}
}

function publicMissionStatus(value: unknown, projectId: string, missionId: string): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('mission status is invalid')
  const state = value as Record<string,unknown>
  if (state.project_id !== projectId || state.mission_id !== missionId || typeof state.status !== 'string'
      || typeof state.goal !== 'string' || typeof state.next_action !== 'string' || !Array.isArray(state.job_receipts)
      || !state.counts || typeof state.counts !== 'object' || !state.usage || typeof state.usage !== 'object'
      || !state.active_reservations || typeof state.active_reservations !== 'object') throw new Error('mission status is invalid')
  const proposals = Array.isArray(state.staged_proposals) ? state.staged_proposals : []
  return {
    project_id:projectId, mission_id:missionId, status:state.status, goal:sanitizeExternal(state.goal,2000),
    next_action:sanitizeExternal(state.next_action,2000), ...(typeof state.updated_at === 'string' ? {updated_at:state.updated_at} : {}),
    ...(Number.isSafeInteger(state.sequence) ? {sequence:state.sequence} : {}),
    job_receipts:state.job_receipts, job_receipts_truncated:state.job_receipts_truncated === true,
    proposal_digest:typeof state.proposal_digest === 'string' ? state.proposal_digest : null,
    staged_proposals:proposals.slice(0,30).map((item: any) => ({task_id:item.task_id,title:sanitizeExternal(String(item.title??''),200),
      changes:Array.isArray(item.changes) ? item.changes.slice(0,128).map((change:any) => ({path:change.path,
        baseSha256:change.baseSha256,stagedSha256:change.stagedSha256})) : []})),
    counts:state.counts, usage:state.usage, active_reservations:state.active_reservations, provider_quota:state.provider_quota,
  }
}

function publicWorkspaceResult(value: unknown, projectId: string, tool: string): Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('workspace result is invalid')
  const result=value as Record<string,unknown>
  if (tool==='workspace_read') {
    if (typeof result.path!=='string' || result.path.includes('\0') || isAbsolute(result.path) || /^[A-Za-z]:/.test(result.path) || result.path.startsWith('\\') || result.path.replace(/\\/g,'/').split('/').includes('..')
        || (result.content!==undefined && typeof result.content!=='string') || (result.entries!==undefined && (!Array.isArray(result.entries)||result.entries.length>10000))) throw new Error('workspace result is invalid')
    return {project_id:projectId,path:result.path,...(typeof result.content==='string'?{content:result.content}:{}),...(Array.isArray(result.entries)?{entries:result.entries}:{}),
      ...(result.truncated===true?{truncated:true}:{}),...(Number.isSafeInteger(result.total_entries)?{total_entries:result.total_entries}:{})}
  }
  if (tool==='workspace_search') {
    if (typeof result.query!=='string' || !Array.isArray(result.results) || result.results.length>100 || !Number.isSafeInteger(result.files_scanned)) throw new Error('workspace result is invalid')
    const hits=result.results.map(item=>{
      if (!item || typeof item!=='object' || Array.isArray(item)) throw new Error('workspace result is invalid')
      const hit=item as Record<string,unknown>
      if (typeof hit.path!=='string' || !hit.path || hit.path.includes('\0') || isAbsolute(hit.path) || /^[A-Za-z]:/.test(hit.path) || hit.path.startsWith('\\')
          || hit.path.replace(/\\/g,'/').split('/').includes('..') || !Number.isSafeInteger(hit.line) || Number(hit.line)<1 || typeof hit.text!=='string' || hit.text.length>4000) throw new Error('workspace result is invalid')
      return {path:hit.path,line:hit.line,text:sanitizeExternal(hit.text,4000)}
    })
    return {project_id:projectId,query:sanitizeExternal(result.query,2000),results:hits,files_scanned:result.files_scanned,
      ...(result.file_limit_reached===true?{file_limit_reached:true}:{}),...(result.time_limit_reached===true?{time_limit_reached:true}:{})}
  }
  if (tool==='git_readonly' && typeof result.operation==='string' && ['status','diff','log','show'].includes(result.operation)
      && typeof result.output==='string' && result.output.length<=1_000_000) return {project_id:projectId,operation:result.operation,output:result.output,...(result.truncated===true?{truncated:true}:{})}
  throw new Error('workspace result is invalid')
}

/** Authenticated loopback bridge from the Parallax stdio MCP process to the trusted desktop project registry. */
export async function startDz23McpRuntimeBridge(options: Dz23McpRuntimeBridgeOptions) {
  if (!options || !isAbsolute(options.dataDir) || resolve(options.dataDir) === parse(resolve(options.dataDir)).root
      || typeof options.listProjects !== 'function' || typeof options.listCliInventory !== 'function' || typeof options.listAcpProfiles !== 'function'
      || typeof options.providerInventory !== 'function'
      || typeof options.listDesktopTargets !== 'function'
      || typeof options.changeDesktopTarget !== 'function'
      || typeof options.providerCatalog!=='function'||typeof options.providerGatewayStatus!=='function'
      || typeof options.beginProviderOAuth!=='function' || typeof options.cancelProviderOAuth!=='function'
      || typeof options.listMissions !== 'function' || typeof options.missionStatus !== 'function'
      || typeof options.startAcpMission !== 'function' || typeof options.pauseMission!=='function'
      || typeof options.resumeMission!=='function' || typeof options.cancelMission!=='function') {
    throw new TypeError('invalid Parallax MCP runtime bridge configuration')
  }
  const descriptorPath = join(resolve(options.dataDir),'dz23-mcp-runtime.json')
  const token = randomBytes(32).toString('hex')
  let active = 0
  let server: Server
  server = createServer(async (req,res) => {
    if (!loopback(req)) return send(res,403,{error:'forbidden'})
    if (!tokenMatches(req.headers.authorization,token)) return send(res,401,{error:'unauthorized'})
    if (active >= MAX_IN_FLIGHT) return send(res,429,{error:'busy'})
    active++
    const controller=new AbortController()
    const abortOnDisconnect=()=>{if(!res.writableEnded)controller.abort()}
    req.once('aborted',abortOnDisconnect)
    res.once('close',abortOnDisconnect)
    const control={signal:controller.signal}
    try {
      if (req.method === 'POST' && ['/v1/history/request','/v1/history/read','/v1/history/revoke'].includes(req.url ?? '')) {
        if (!options.history) return send(res,503,{error:'operation_unavailable'})
        const input = await readJson(req, 1024)
        const keys = req.url === '/v1/history/request' ? ['conversation_id']
          : req.url === '/v1/history/read' ? ['conversation_id','capability'] : ['capability']
        if (!input || Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input,key))
            || (keys.includes('conversation_id') && (typeof input.conversation_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.conversation_id)))
            || (keys.includes('capability') && (typeof input.capability !== 'string' || !/^[a-f0-9]{64}$/.test(input.capability)))) {
          return send(res,400,{error:'invalid_request'})
        }
        control.signal.throwIfAborted()
        if (req.url === '/v1/history/request') {
          const grant = await options.history.requestAccess(input.conversation_id as string, control.signal)
          if (control.signal.aborted) {
            if (grant.status === 'granted') options.history.revoke(grant.capability)
            return
          }
          return send(res,200,grant)
        }
        if (req.url === '/v1/history/revoke') return send(res,200,{revoked:options.history.revoke(input.capability as string)})
        const result = await options.history.read(input.capability as string,input.conversation_id as string)
        control.signal.throwIfAborted()
        return send(res,200,result)
      }
      if (req.method === 'GET' && req.url === '/v1/projects') {
        return send(res,200,{projects:validateProjects(await options.listProjects())})
      }
      if (req.method === 'GET' && req.url === '/v1/agents/cli-inventory') {
        return send(res,200,{agents:validateCliInventory(await options.listCliInventory())})
      }
      if (req.method === 'GET' && req.url === '/v1/acp/profiles') {
        return send(res,200,{profiles:validateAcpProfiles(await options.listAcpProfiles())})
      }
      if (req.method === 'GET' && req.url === '/v1/providers/results-policy') {
        if (!options.resultsPolicy) return send(res,503,{error:'operation_unavailable'})
        return send(res,200,publicResultsPolicy(await options.resultsPolicy()))
      }
      if (req.method === 'POST' && req.url === '/v1/providers/results-save') {
        if (!options.saveStoredResult) return send(res,503,{error:'operation_unavailable'})
        const parsed=providerResultSaveInput.safeParse(await readJson(req,1_600_000))
        if (!parsed.success || !REQUEST_ID.test(parsed.data.request_id)) return send(res,400,{error:'invalid_request'})
        const value=await options.saveStoredResult(parsed.data,control)
        if (!value || typeof value!=='object' || Array.isArray(value)) return send(res,502,{error:'invalid_response'})
        const receipt=value as Record<string,unknown>
        if (receipt.request_id!==parsed.data.request_id) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:parsed.data.request_id,status:'cancelled'})
        if (receipt.status!=='saved' || typeof receipt.result_id!=='string' || !/^[a-f0-9]{16}$/.test(receipt.result_id)) return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:parsed.data.request_id,status:'saved',result_id:receipt.result_id})
      }
      if (req.method === 'POST' && req.url === '/v1/providers/results-delete') {
        if (!options.deleteStoredResult) return send(res,503,{error:'operation_unavailable'})
        const input=await readJson(req,1024)
        if (!input || Object.keys(input).some(key=>!['request_id','result_id'].includes(key))
            || typeof input.request_id!=='string' || !REQUEST_ID.test(input.request_id)
            || typeof input.result_id!=='string' || !/^[a-f0-9]{16}$/.test(input.result_id)) return send(res,400,{error:'invalid_request'})
        const value=await options.deleteStoredResult({request_id:input.request_id,result_id:input.result_id},control)
        if (!value || typeof value!=='object' || Array.isArray(value)) return send(res,502,{error:'invalid_response'})
        const receipt=value as Record<string,unknown>
        if (receipt.request_id!==input.request_id) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:input.request_id,status:'cancelled'})
        if (receipt.status!=='deleted' || receipt.result_id!==input.result_id) return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:input.request_id,result_id:input.result_id,status:'deleted'})
      }
      if (req.method === 'POST' && req.url === '/v1/providers/results-export') {
        if (!options.exportStoredResult) return send(res,503,{error:'operation_unavailable'})
        const input=await readJson(req,1024)
        if (!input || Object.keys(input).length!==2 || typeof input.request_id!=='string' || !REQUEST_ID.test(input.request_id)
            || typeof input.result_id!=='string' || !/^[a-f0-9]{16}$/.test(input.result_id)) return send(res,400,{error:'invalid_request'})
        const value=await options.exportStoredResult({request_id:input.request_id,result_id:input.result_id},control)
        if (!value || typeof value!=='object' || Array.isArray(value)) return send(res,502,{error:'invalid_response'})
        const receipt=value as Record<string,unknown>
        if (receipt.request_id!==input.request_id) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:input.request_id,status:'cancelled'})
        if (receipt.status!=='exported' || receipt.result_id!==input.result_id || typeof receipt.content!=='string'
            || Buffer.byteLength(receipt.content,'utf8')>262144) return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:input.request_id,status:'exported',result_id:input.result_id,content:receipt.content})
      }
      if (req.method === 'POST' && req.url === '/v1/providers/results-read') {
        if (!options.readStoredResult) return send(res,503,{error:'operation_unavailable'})
        const input=await readJson(req,1024)
        if (!input || Object.keys(input).some(key=>!['request_id','result_id'].includes(key))
            || typeof input.request_id!=='string' || !REQUEST_ID.test(input.request_id)
            || typeof input.result_id!=='string' || !/^[a-f0-9]{16}$/.test(input.result_id)) return send(res,400,{error:'invalid_request'})
        const value=await options.readStoredResult({request_id:input.request_id,result_id:input.result_id},control)
        if (!value || typeof value!=='object' || Array.isArray(value)) return send(res,502,{error:'invalid_response'})
        const receipt=value as Record<string,unknown>
        if (receipt.request_id!==input.request_id) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:input.request_id,status:'cancelled'})
        if (receipt.status!=='read' || receipt.result_id!==input.result_id || typeof receipt.content!=='string'
            || Buffer.byteLength(receipt.content,'utf8')>262144) return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:input.request_id,status:'read',result_id:input.result_id,content:receipt.content})
      }
      if (req.method === 'POST' && req.url === '/v1/providers/results-list') {
        if (!options.listStoredResults) return send(res,503,{error:'operation_unavailable'})
        const input=await readJson(req,1024)
        if (!input || Object.keys(input).length!==1 || typeof input.request_id!=='string' || !REQUEST_ID.test(input.request_id)) return send(res,400,{error:'invalid_request'})
        const value=await options.listStoredResults({request_id:input.request_id},control)
        if (!value || typeof value!=='object' || Array.isArray(value)) return send(res,502,{error:'invalid_response'})
        const receipt=value as Record<string,unknown>
        if (receipt.request_id!==input.request_id) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:input.request_id,status:'cancelled'})
        if (receipt.status!=='listed') return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:input.request_id,status:'listed',...publicStoredResultList({ok:true,...receipt})})
      }
      if (req.method === 'GET' && req.url === '/v1/providers/routing-policy') {
        if (!options.routingStatus) return send(res,503,{error:'operation_unavailable'})
        return send(res,200,publicRoutingPolicy(await options.routingStatus()))
      }
      if (req.method === 'GET' && req.url === '/v1/providers/inventory') return send(res,200,publicProviderInventory(await options.providerInventory()))
      if (req.method === 'GET' && req.url === '/v1/providers/desktop-targets') return send(res,200,publicDesktopTargets(await options.listDesktopTargets()))
      if (req.method === 'GET' && req.url === '/v1/providers/catalog') return send(res,200,publicProviderCatalog(await options.providerCatalog()))
      if (req.method === 'GET' && req.url === '/v1/providers/gateway-status') return send(res,200,publicProviderGatewayStatus(await options.providerGatewayStatus()))
      if (req.method === 'POST' && req.url === '/v1/reviews/analyze') {
        if (!options.analyzeFindings) return send(res,503,{error:'operation_unavailable'})
        const parsed = reviewAnalysisInput.safeParse(await readJson(req))
        if (!parsed.success) return send(res,400,{error:'invalid_request'})
        return send(res,200,await options.analyzeFindings(parsed.data,control))
      }
      if (req.method === 'POST' && req.url === '/v1/reviews/synthesize') {
        if (!options.synthesizeReviews) return send(res,503,{error:'operation_unavailable'})
        const parsed = reviewSynthesisInput.safeParse(await readJson(req))
        if (!parsed.success) return send(res,400,{error:'invalid_request'})
        const result = await options.synthesizeReviews(parsed.data,control)
        return send(res,200,result)
      }
      if (req.method !== 'POST' || !['/v1/projects/initialize','/v1/missions/list','/v1/missions/status','/v1/missions/start-provider','/v1/missions/start-original','/v1/missions/start-acp','/v1/missions/pause','/v1/missions/resume','/v1/missions/cancel','/v1/project/inspect','/v1/workspace/inspect','/v1/runtime/inspect','/v1/runtime/execute-consented','/v1/providers/routing-policy','/v1/providers/results-policy','/v1/providers/oauth/begin','/v1/providers/oauth/cancel','/v1/providers/desktop-target-action','/v1/providers/verify-model','/v1/providers/health-check'].includes(req.url ?? '')) return send(res,404,{error:'not_found'})
      const input = await readJson(req,req.url==='/v1/runtime/inspect'||req.url==='/v1/runtime/execute-consented'?MAX_RUNTIME_INSPECT_BYTES:MAX_REQUEST_BYTES)
      if (!input) return send(res,400,{error:'invalid_request'})
      if (controller.signal.aborted) throw new DOMException('MCP runtime request was cancelled','AbortError')
      if (req.url==='/v1/projects/initialize') {
        if (!options.initializeProject || Object.keys(input).some(key=>!['project_id','workspace','repository','branch'].includes(key))
            || typeof input.project_id!=='string' || !PROJECT_ID.test(input.project_id)
            || ['workspace','repository','branch'].some(key=>input[key]!==undefined
              && (typeof input[key]!=='string'||input[key].length<1||input[key].length>(key==='branch'?255:1024)||/[\0\r\n]/.test(input[key] as string)))) return send(res,400,{error:'invalid_request'})
        const result=await options.initializeProject({project_id:input.project_id,
          ...(typeof input.workspace==='string'?{workspace:input.workspace}:{}),
          ...(typeof input.repository==='string'?{repository:input.repository}:{}),
          ...(typeof input.branch==='string'?{branch:input.branch}:{})},control)
        if (!result || typeof result!=='object' || Array.isArray(result)
            || (result as Record<string,unknown>).project_id!==input.project_id
            || (result as Record<string,unknown>).status!=='initialized') return send(res,502,{error:'invalid_response'})
        return send(res,200,{project_id:input.project_id,status:'initialized'})
      }
      if (req.url==='/v1/providers/results-policy') {
        if (!options.setResultsPolicy) return send(res,503,{error:'operation_unavailable'})
        if (Object.keys(input).some(key=>!['request_id','enabled'].includes(key))
            || typeof input.request_id!=='string' || !REQUEST_ID.test(input.request_id)
            || typeof input.enabled!=='boolean') return send(res,400,{error:'invalid_request'})
        const result=await options.setResultsPolicy({request_id:input.request_id,enabled:input.enabled},control)
        if (!result || typeof result!=='object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt=result as Record<string,unknown>
        if (receipt.request_id!==input.request_id || !['updated','cancelled'].includes(String(receipt.status))) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:input.request_id,status:'cancelled'})
        if (receipt.enabled!==input.enabled) return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:input.request_id,status:'updated',enabled:input.enabled})
      }
      if (req.url==='/v1/providers/routing-policy') {
        if (!options.setRoutingPolicy) return send(res,503,{error:'operation_unavailable'})
        if (Object.keys(input).some(key=>!['request_id','allow_fallback','max_attempts'].includes(key))
            || typeof input.request_id!=='string' || !REQUEST_ID.test(input.request_id)
            || typeof input.allow_fallback!=='boolean' || !Number.isInteger(input.max_attempts)
            || Number(input.max_attempts)<1 || Number(input.max_attempts)>5
            || (!input.allow_fallback && input.max_attempts!==1)) return send(res,400,{error:'invalid_request'})
        const request={request_id:input.request_id,allow_fallback:input.allow_fallback,max_attempts:Number(input.max_attempts)}
        const result=await options.setRoutingPolicy(request,control)
        if (!result || typeof result!=='object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt=result as Record<string,unknown>
        if (receipt.request_id!==request.request_id || !['updated','cancelled'].includes(String(receipt.status))) return send(res,502,{error:'invalid_response'})
        if (receipt.status==='cancelled') return send(res,200,{request_id:request.request_id,status:'cancelled'})
        const policy=publicRoutingPolicy(receipt)
        if (policy.policy.allow_fallback!==request.allow_fallback || policy.policy.max_attempts!==request.max_attempts) return send(res,502,{error:'invalid_response'})
        return send(res,200,{request_id:request.request_id,status:'updated',...policy})
      }
      if (req.url==='/v1/providers/oauth/begin' || req.url==='/v1/providers/oauth/cancel') {
        if (Object.keys(input).some(key=>!['request_id','provider_name'].includes(key))
            || typeof input.request_id!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
            || typeof input.provider_name!=='string' || !input.provider_name.trim() || input.provider_name.length>100 || /[\0\r\n]/.test(input.provider_name)) return send(res,400,{error:'invalid_request'})
        const request={request_id:input.request_id,provider_name:input.provider_name}
        const action=req.url==='/v1/providers/oauth/begin'?'begin':'cancel'
        const result=action==='begin'?await options.beginProviderOAuth(request,control):await options.cancelProviderOAuth(request,control)
        return send(res,200,publicProviderOAuthResult(result,request,action))
      }
      if (req.url==='/v1/providers/health-check') {
        if (!options.healthCheck) return send(res,503,{error:'operation_unavailable'})
        const result=await options.healthCheck(input,control)
        if (!result||typeof result!=='object'||Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt=result as Record<string,unknown>
        if (!['completed','cancelled'].includes(String(receipt.status))||!Array.isArray(receipt.results)||receipt.results.length>7) return send(res,502,{error:'invalid_response'})
        const results=receipt.results.map((entry:unknown)=>{
          if (!entry||typeof entry!=='object'||Array.isArray(entry)) throw new TypeError('Invalid health check receipt')
          const item=entry as Record<string,unknown>
          if (typeof item.target!=='string'||item.target.length>256||!['verified','failed'].includes(String(item.status))) throw new TypeError('Invalid health check receipt')
          if (item.status==='failed') return {target:item.target,status:'failed'}
          if (!item.result||typeof item.result!=='object'||Array.isArray(item.result)) throw new TypeError('Invalid health check receipt')
          const verified=item.result as Record<string,unknown>
          if (typeof verified.provider!=='string'||typeof verified.model!=='string'||typeof verified.verified_at!=='string'
              ||!Number.isFinite(Date.parse(verified.verified_at))||typeof verified.latency_ms!=='number'||!Number.isFinite(verified.latency_ms)
              ||verified.latency_ms<0||(verified.estimated_cost_usd!==null&&(typeof verified.estimated_cost_usd!=='number'||!Number.isFinite(verified.estimated_cost_usd)||verified.estimated_cost_usd<0))) throw new TypeError('Invalid health check receipt')
          return {target:item.target,status:'verified',result:{provider:verified.provider,model:verified.model,verified_at:verified.verified_at,
            latency_ms:verified.latency_ms,estimated_cost_usd:verified.estimated_cost_usd,expected_reply:verified.expected_reply===true}}
        })
        return send(res,200,{status:receipt.status,results})
      }
      if (req.url==='/v1/providers/verify-model') {
        const allowed=['request_id','target','confirm_billable','base_url','auth_source','input_price_per_million_usd','output_price_per_million_usd','timeout_ms','max_output_tokens']
        if (Object.keys(input).some(key=>!allowed.includes(key))) return send(res,400,{error:'invalid_request'})
        if (!options.verifyModel) return send(res,503,{error:'operation_unavailable'})
        const result=await options.verifyModel(input,control)
        if (!result || typeof result!=='object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt=result as Record<string,unknown>
        if (receipt.status==='cancelled') return send(res,200,{status:'cancelled'})
        if (receipt.status!=='verified' || receipt.inference_verified!==true || typeof receipt.provider!=='string'
            || typeof receipt.model!=='string' || typeof receipt.verified_at!=='string' || !Number.isFinite(Date.parse(receipt.verified_at))
            || typeof receipt.latency_ms!=='number' || !Number.isFinite(receipt.latency_ms) || receipt.latency_ms<0
            || (receipt.estimated_cost_usd!==null && (typeof receipt.estimated_cost_usd!=='number'||!Number.isFinite(receipt.estimated_cost_usd)||receipt.estimated_cost_usd<0))) return send(res,502,{error:'invalid_response'})
        return send(res,200,{status:'verified',inference_verified:true,provider:receipt.provider,model:receipt.model,verified_at:receipt.verified_at,
          latency_ms:receipt.latency_ms,estimated_cost_usd:receipt.estimated_cost_usd,expected_reply:receipt.expected_reply===true})
      }
      if (req.url==='/v1/providers/desktop-target-action') {
        if (Object.keys(input).some(key=>!['request_id','target_id','action'].includes(key))
            || typeof input.request_id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
            || !['claude_code','claude_desktop','codex'].includes(String(input.target_id))||!['connect','disconnect'].includes(String(input.action))) return send(res,400,{error:'invalid_request'})
        const actionInput={request_id:input.request_id,target_id:input.target_id as 'claude_code'|'claude_desktop'|'codex',action:input.action as 'connect'|'disconnect'}
        return send(res,200,publicDesktopTargetAction(await options.changeDesktopTarget(actionInput,control),actionInput))
      }
      if (req.url==='/v1/project/inspect') {
        if (!options.inspectProject || Object.keys(input).some(key=>key!=='project_id')
            || typeof input.project_id!=='string' || !/^parallax-[a-f0-9]{32}$/.test(input.project_id)) return send(res,400,{error:'invalid_request'})
        const result=await options.inspectProject(input.project_id) as {repository?: Record<string,unknown>}
        const repo=result?.repository
        if (!repo || typeof repo.status!=='string') return send(res,503,{error:'inspection_unavailable'})
        // Never return local filesystem paths over MCP.
        const allowed=['status','reason','branch','head','staged','unstaged','untracked','conflicted','changed']
        const repository=Object.fromEntries(allowed.filter(key=>Object.hasOwn(repo,key)).map(key=>[key,repo[key]]))
        return send(res,200,{project_id:input.project_id,repository})
      }
      if (req.url==='/v1/workspace/inspect') {
        if (Object.keys(input).some(key=>!['project_id','tool','arguments'].includes(key)) || typeof input.project_id!=='string' || !PROJECT_ID.test(input.project_id)
            || !['workspace_read','workspace_search','git_readonly'].includes(String(input.tool)) || !input.arguments || typeof input.arguments!=='object' || Array.isArray(input.arguments)) return send(res,400,{error:'invalid_request'})
        const args=input.arguments as Record<string,unknown>
        if(input.tool==='cli_mission_patch_read'&&(typeof args.mission_id!=='string'
          ||! /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(args.mission_id)||args.task_id!=='cli-patch')) return send(res,400,{error:'invalid_request'})
        if(input.tool==='cli_mission_patch_audit_start'&&(typeof args.project_id!=='string'||!PROJECT_ID.test(args.project_id)
          ||typeof args.mission_id!=='string'||! /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(args.mission_id)
          ||typeof args.source_mission_id!=='string'||! /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(args.source_mission_id)
          ||args.mission_id===args.source_mission_id||typeof args.source_sha256!=='string'||!/^[a-f0-9]{64}$/.test(args.source_sha256)
          ||typeof args.goal!=='string'||!args.goal.trim()||args.goal.length>8000||args.goal.includes('\0')
          ||typeof args.cli_id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(args.cli_id))) return send(res,400,{error:'invalid_request'})
        const keys=input.tool==='workspace_read'?['path']:input.tool==='workspace_search'?['query','regex','max_results']:['operation']
        if (Object.keys(args).some(key=>!keys.includes(key))
            || (input.tool==='workspace_read' && args.path!==undefined && (typeof args.path!=='string' || args.path.length>4096 || args.path.includes('\0')
              || args.path.startsWith('/') || args.path.startsWith('\\') || /^[A-Za-z]:/.test(args.path) || args.path.replace(/\\/g,'/').split('/').includes('..')))
            || (input.tool==='workspace_search' && (typeof args.query!=='string' || !args.query.trim() || args.query.length>2000 || args.query.includes('\0')
              || (args.regex!==undefined && typeof args.regex!=='boolean') || (args.max_results!==undefined && (!Number.isInteger(args.max_results)||Number(args.max_results)<1||Number(args.max_results)>100))))
            || (input.tool==='git_readonly' && args.operation!==undefined && !['status','diff','log','show'].includes(String(args.operation)))) return send(res,400,{error:'invalid_request'})
        if (!options.inspectWorkspace) return send(res,503,{error:'workspace_unavailable'})
        const result=await options.inspectWorkspace({project_id:input.project_id,tool:input.tool as 'workspace_read'|'workspace_search'|'git_readonly',arguments:args})
        return send(res,200,publicWorkspaceResult(result,input.project_id,String(input.tool)))
      }
      if (req.url==='/v1/runtime/inspect') {
        const tools=new Set(['mission_list','list_models','cost_estimate','routing_explain','mission_status_job','handoff_export','playbook_get','account_status','discover_models','cli_mission_review_start','cli_mission_patch_start','cli_mission_patch_audit_start','cli_mission_patch_read','mission_pause','mission_resume','mission_cancel','mission_claim','mission_release','mission_staged_proposals','mission_staged_proposals_discard','mission_staged_proposal_read','budget_reservations_list','mission_task_reconciliation_preview','mission_task_reconciliation_open','mission_task_reconciliation_decide','mission_task_reconciliation_redrive','mission_task_dlq_redrive_preview','mission_task_dlq_redrive','memory_erase_preview','memory_erase_confirm','memory_checkpoint','budget_system_reservations_list','budget_system_reconcile','budget_system_reconcile_decide','patch_validate_approve','patch_validate','patch_validate_status','patch_validate_cancel'])
        if (!options.inspectAgentRuntimeTool || Object.keys(input).some(key=>!['tool','arguments'].includes(key))
            || typeof input.tool!=='string'||!tools.has(input.tool)||!input.arguments||typeof input.arguments!=='object'||Array.isArray(input.arguments)) return send(res,400,{error:'invalid_request'})
        const args=input.arguments as Record<string,unknown>
        const allowedKeys=input.tool==='mission_list'?new Set(['limit','cursor']):input.tool==='cli_mission_patch_read'?new Set(['mission_id','task_id']):input.tool==='cli_mission_patch_audit_start'?new Set(['project_id','mission_id','source_mission_id','source_sha256','goal','cli_id']):['cli_mission_review_start','cli_mission_patch_start'].includes(input.tool)?new Set(['project_id','mission_id','goal','prompt','evidence_paths','cli_id','acceptance_criteria','idempotency_key','lease_token']):input.tool==='list_models'?new Set([]):input.tool==='cost_estimate'?new Set(['tool','prompt','prompt_chars','models','roles','max_agents','synthesis','task_type'])
          :input.tool==='routing_explain'?new Set(['task_type','role','target','prompt','goal','complexity_signals'])
            :input.tool==='mission_status_job'?new Set(['job_id','project_id','mission_id'])
              :input.tool==='handoff_export'?new Set(['project_id','mission_id'])
              :input.tool==='playbook_get'?new Set(['name','arguments'])
                :input.tool==='account_status'?new Set(['refresh'])
                  :input.tool==='discover_models'?new Set(['provider','refresh','cache_only'])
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
        if((input.tool==='mission_cancel'||input.tool==='mission_pause'||input.tool==='mission_resume')&&(typeof args.job_id!=='string'||args.job_id.length<1||args.job_id.length>128
            ||(args.lease_token!==undefined&&(typeof args.lease_token!=='string'||args.lease_token.length<1||args.lease_token.length>512)))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='mission_list'&&((args.limit!==undefined&&(!Number.isInteger(args.limit)||Number(args.limit)<1||Number(args.limit)>200))
            ||(args.cursor!==undefined&&(typeof args.cursor!=='string'||!/^[0-9]{1,16}$/.test(args.cursor))))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='discover_models'&&((args.provider!==undefined&&(typeof args.provider!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(args.provider)))
            ||(args.refresh!==undefined&&typeof args.refresh!=='boolean')||(args.cache_only!==undefined&&typeof args.cache_only!=='boolean'))) return send(res,400,{error:'invalid_request'})
        if(Object.keys(args).length>(input.tool==='memory_checkpoint'?19:['mission_task_reconciliation_decide','mission_task_reconciliation_redrive','mission_task_dlq_redrive'].includes(input.tool)?14:12)||Object.keys(args).some(key=>!allowedKeys.has(key))) return send(res,400,{error:'invalid_request'})
        if((input.tool==='patch_validate_approve'||input.tool==='patch_validate')&&(typeof args.patch!=='string'||args.patch.length>1_000_000
            ||typeof args.command!=='string'||args.command.length<1||args.command.length>500||/[\0\r\n]/.test(args.command)
            ||(args.timeout_ms!==undefined&&(!Number.isInteger(args.timeout_ms)||Number(args.timeout_ms)<5000||Number(args.timeout_ms)>1800000)))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='patch_validate'&&(typeof args.approval_token!=='string'||args.approval_token.length<32||args.approval_token.length>128)) return send(res,400,{error:'invalid_request'})
        if(['patch_validate_status','patch_validate_cancel'].includes(input.tool)&&(typeof args.project_id!=='string'||!PROJECT_ID.test(args.project_id)
            ||typeof args.job_id!=='string'||!/^job-[0-9a-f-]{36}$/i.test(args.job_id))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='memory_checkpoint'&&args.lease_token!==undefined&&(typeof args.lease_token!=='string'||args.lease_token.length<1||args.lease_token.length>128)) return send(res,400,{error:'invalid_request'})
        if(['mission_claim','mission_release','mission_staged_proposals','mission_staged_proposals_discard','mission_staged_proposal_read','mission_task_reconciliation_preview','mission_task_reconciliation_open','mission_task_reconciliation_decide','mission_task_reconciliation_redrive','mission_task_dlq_redrive_preview','mission_task_dlq_redrive','memory_erase_preview','memory_erase_confirm','memory_checkpoint'].includes(input.tool)
            &&(typeof args.mission_id!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(args.mission_id))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='mission_claim'&&(typeof args.identity!=='string'||!args.identity.trim()||args.identity.length>128
            ||(args.lease_ms!==undefined&&(!Number.isInteger(args.lease_ms)||Number(args.lease_ms)<1000||Number(args.lease_ms)>3600000))
            ||(args.lease_token!==undefined&&(typeof args.lease_token!=='string'||args.lease_token.length<1||args.lease_token.length>128)))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='mission_release'&&(typeof args.token!=='string'||args.token.length<1||args.token.length>128)) return send(res,400,{error:'invalid_request'})
        if(input.tool==='mission_staged_proposals_discard'&&(typeof args.expected_digest!=='string'||!/^[a-f0-9]{64}$/.test(args.expected_digest))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='mission_staged_proposal_read'&&(typeof args.task_id!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(args.task_id)
            ||typeof args.path!=='string'||args.path.length>4096||args.path.startsWith('/')||args.path.includes('\\')||args.path.includes('\0')
            ||args.path.split('/').some(part=>!part||part==='.'||part==='..')||!['base','proposal'].includes(String(args.part)))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='budget_reservations_list'&&((args.limit!==undefined&&(!Number.isInteger(args.limit)||Number(args.limit)<1||Number(args.limit)>200))
            ||(args.offset!==undefined&&(!Number.isInteger(args.offset)||Number(args.offset)<0||Number(args.offset)>99999)))) return send(res,400,{error:'invalid_request'})
        if(input.tool==='budget_system_reservations_list'&&((args.limit!==undefined&&(!Number.isInteger(args.limit)||Number(args.limit)<1||Number(args.limit)>200))
            ||(args.offset!==undefined&&(!Number.isInteger(args.offset)||Number(args.offset)<0||Number(args.offset)>99999)))) return send(res,400,{error:'invalid_request'})
        if(['mission_task_reconciliation_preview','mission_task_reconciliation_open','mission_task_reconciliation_decide','mission_task_dlq_redrive_preview'].includes(input.tool)
            &&(typeof args.mission_id!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(args.mission_id)
              ||typeof args.task_id!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(args.task_id)
              ||typeof args.task_attempt_id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(args.task_attempt_id)
              ||!Number.isInteger(args.task_generation)||Number(args.task_generation)<1||typeof args.plan_hash!=='string'||!/^[a-f0-9]{64}$/.test(args.plan_hash)
              ||!Number.isInteger(args.expected_sequence)||Number(args.expected_sequence)<0
              ||(input.tool==='mission_task_dlq_redrive_preview'&&(!Array.isArray(args.nodes)||args.nodes.length<1||args.nodes.length>30)))) return send(res,400,{error:'invalid_request'})
        if(['mission_task_reconciliation_redrive','mission_task_dlq_redrive'].includes(input.tool)) {
          const ids=input.tool==='mission_task_reconciliation_redrive'?['action_id','resolves_terminal_action_id','task_id']:['action_id','task_id']
          const digests=input.tool==='mission_task_reconciliation_redrive'?['expected_terminal_digest','expected_call_set_digest','evidence_digest']:['expected_task_digest','expected_call_set_digest','evidence_digest']
          if(ids.some(key=>typeof args[key]!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(String(args[key])))
              ||digests.some(key=>typeof args[key]!=='string'||!/^[a-f0-9]{64}$/.test(String(args[key])))
              ||typeof args.task_attempt_id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(args.task_attempt_id)
              ||!Number.isInteger(args.task_generation)||Number(args.task_generation)<1||typeof args.plan_hash!=='string'||!/^[a-f0-9]{64}$/.test(args.plan_hash)
              ||!Number.isInteger(args.expected_sequence)||Number(args.expected_sequence)<0||!Array.isArray(args.nodes)||args.nodes.length<1||args.nodes.length>30
              ||typeof args.reason!=='string'||!args.reason.trim()||args.reason.length>1000
              ||typeof args.evidence_kind!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(args.evidence_kind)) return send(res,400,{error:'invalid_request'})
        }
        if(input.tool==='memory_erase_confirm'&&(typeof args.challenge!=='string'||args.challenge.length<32||args.challenge.length>128)) return send(res,400,{error:'invalid_request'})
        if(['mission_task_reconciliation_open','mission_task_reconciliation_decide'].includes(input.tool)) {
          const actionIds=input.tool==='mission_task_reconciliation_open'?['action_id']:['action_id','resolves_action_id']
          const digests=input.tool==='mission_task_reconciliation_open'?['expected_call_set_digest','evidence_digest']:['expected_open_digest','expected_call_set_digest','evidence_digest']
          if(actionIds.some(key=>typeof args[key]!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(String(args[key])))
              ||digests.some(key=>typeof args[key]!=='string'||!/^[a-f0-9]{64}$/.test(String(args[key])))
              ||typeof args.reason!=='string'||!args.reason.trim()||args.reason.length>1000
              ||typeof args.evidence_kind!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(args.evidence_kind)
              ||(input.tool==='mission_task_reconciliation_decide'&&(typeof args.expected_open_digest!=='string'||!['confirmed_not_applied'].includes(String(args.decision))))) return send(res,400,{error:'invalid_request'})
        }
        const systemReconcileIds=input.tool==='budget_system_reconcile'?['action_id','attempt_id','provider_call_id','reservation_id']
          :input.tool==='budget_system_reconcile_decide'?['action_id','resolves_action_id','attempt_id','provider_call_id','reservation_id']:[]
        const systemUsage=args.usage&&typeof args.usage==='object'&&!Array.isArray(args.usage)?args.usage as Record<string,unknown>:undefined
        const systemUsageInvalid=input.tool==='budget_system_reconcile_decide'&&args.usage!==undefined&&(!systemUsage
          ||Object.keys(systemUsage).sort().join(',')!=='cost_source,input_tokens,output_tokens,reported_cost_usd,total_tokens'
          ||!Number.isSafeInteger(systemUsage.input_tokens)||Number(systemUsage.input_tokens)<0
          ||!Number.isSafeInteger(systemUsage.output_tokens)||Number(systemUsage.output_tokens)<0
          ||!Number.isSafeInteger(systemUsage.total_tokens)||Number(systemUsage.total_tokens)!==Number(systemUsage.input_tokens)+Number(systemUsage.output_tokens)
          ||(systemUsage.reported_cost_usd!==null&&(!Number.isFinite(systemUsage.reported_cost_usd)||Number(systemUsage.reported_cost_usd)<0
            ||Number(systemUsage.reported_cost_usd)>1_000_000||Math.round(Number(systemUsage.reported_cost_usd)*1e8)/1e8!==Number(systemUsage.reported_cost_usd)))
          ||(systemUsage.reported_cost_usd===null?systemUsage.cost_source!=='unknown':systemUsage.cost_source!=='provider_usage'))
        if(systemReconcileIds.some(key=>typeof args[key]!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(String(args[key])))
            ||(systemReconcileIds.length>0&&(typeof args.expected_event_digest!=='string'||!/^[a-f0-9]{64}$/.test(args.expected_event_digest)
              ||typeof args.evidence_digest!=='string'||!/^[a-f0-9]{64}$/.test(args.evidence_digest)
              ||typeof args.evidence_kind!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(args.evidence_kind)))
            ||(input.tool==='budget_system_reconcile_decide'&&(typeof args.expected_open_digest!=='string'||!/^[a-f0-9]{64}$/.test(args.expected_open_digest)
              ||!['confirmed_not_applied','confirmed_applied'].includes(String(args.decision))
              ||(args.decision==='confirmed_applied'&&(!args.usage||typeof args.usage!=='object'||Array.isArray(args.usage)))
              ||(args.decision==='confirmed_not_applied'&&args.usage!==undefined)||systemUsageInvalid))) return send(res,400,{error:'invalid_request'})
        const result=await options.inspectAgentRuntimeTool({tool:input.tool as 'mission_list'|'list_models'|'cost_estimate'|'routing_explain'|'mission_status_job'|'handoff_export'|'playbook_get'|'account_status'|'discover_models'|'cli_mission_review_start'|'cli_mission_patch_start'|'cli_mission_patch_audit_start'|'cli_mission_patch_read'|'mission_pause'|'mission_resume'|'mission_cancel'|'mission_claim'|'mission_release'|'mission_staged_proposals'|'mission_staged_proposals_discard'|'mission_staged_proposal_read'|'budget_reservations_list'|'mission_task_reconciliation_preview'|'mission_task_reconciliation_open'|'mission_task_reconciliation_decide'|'mission_task_reconciliation_redrive'|'mission_task_dlq_redrive_preview'|'mission_task_dlq_redrive'|'memory_erase_preview'|'memory_erase_confirm'|'memory_checkpoint'|'budget_system_reservations_list'|'budget_system_reconcile'|'budget_system_reconcile_decide'|'patch_validate_approve'|'patch_validate'|'patch_validate_status'|'patch_validate_cancel',arguments:args},control)
        return send(res,200,{value:input.tool==='list_models'?publicRoutingModels(result):input.tool==='account_status'?publicAccountStatus(result):input.tool==='discover_models'?publicModelDiscovery(result):input.tool==='mission_cancel'?publicMissionJobCancel(result):input.tool==='mission_pause'?publicMissionJobPause(result):input.tool==='mission_resume'?publicMissionJobResume(result):result})
      }
      if (req.url==='/v1/runtime/execute-consented') {
        const allowedTools=new Set(['delegate','consensus','swarm_run'])
        if (!options.executeConsentedBillableTool || Object.keys(input).some(key=>!['request_id','tool','arguments'].includes(key))
            || typeof input.request_id!=='string'||!REQUEST_ID.test(input.request_id)
            || typeof input.tool!=='string'||!allowedTools.has(input.tool)
            || !input.arguments||typeof input.arguments!=='object'||Array.isArray(input.arguments)) return send(res,400,{error:'invalid_request'})
        const value=await options.executeConsentedBillableTool({request_id:input.request_id,tool:input.tool as 'delegate'|'consensus'|'swarm_run',arguments:input.arguments as Record<string,unknown>},control)
        return send(res,200,{value})
      }
      if (['/v1/missions/pause','/v1/missions/resume','/v1/missions/cancel'].includes(req.url ?? '')) {
        if (Object.keys(input).some(key=>!['project_id','mission_id'].includes(key)) || typeof input.project_id!=='string' || !PROJECT_ID.test(input.project_id)
            || typeof input.mission_id!=='string' || !MISSION_ID.test(input.mission_id)) return send(res,400,{error:'invalid_request'})
        const method=req.url==='/v1/missions/pause'?options.pauseMission:req.url==='/v1/missions/resume'?options.resumeMission:options.cancelMission
        const result=await method({project_id:input.project_id,mission_id:input.mission_id},control)
        if (!result || typeof result!=='object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt=result as Record<string,unknown>
        if (receipt.status==='cancelled') return send(res,200,{status:'cancelled',project_id:input.project_id,mission_id:input.mission_id})
        if (receipt.project_id!==input.project_id || receipt.mission_id!==input.mission_id || typeof receipt.status!=='string'
            || receipt.status.length>80 || typeof receipt.job_id!=='string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.job_id)) return send(res,502,{error:'invalid_response'})
        return send(res,200,{status:receipt.status,project_id:input.project_id,mission_id:input.mission_id,job_id:receipt.job_id,
          ...(typeof receipt.job_status==='string'?{job_status:receipt.job_status.slice(0,80)}:{}),
          ...(typeof receipt.pause_requested==='boolean'?{pause_requested:receipt.pause_requested}:{})})
      }
      if (req.url === '/v1/missions/start-original') {
        if (!options.startOriginalMission) return send(res,503,{error:'operation_unavailable'})
        if (Object.keys(input).some(key=>!['request','policy'].includes(key))
            || !input.request || typeof input.request!=='object' || Array.isArray(input.request)
            || !input.policy || typeof input.policy!=='object' || Array.isArray(input.policy)) return send(res,400,{error:'invalid_request'})
        const result=await options.startOriginalMission({request:input.request,policy:input.policy},control)
        if (!result || typeof result!=='object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt=result as Record<string,unknown>
        if (receipt.status==='cancelled') return send(res,200,{status:'cancelled'})
        const original=input.request as Record<string,unknown>
        if (receipt.status!=='started' || receipt.project_id!==original.project_id || receipt.mission_id!==original.mission_id
            || typeof receipt.project_id!=='string' || !PROJECT_ID.test(receipt.project_id)
            || typeof receipt.mission_id!=='string' || !MISSION_ID.test(receipt.mission_id)
            || typeof receipt.job_id!=='string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.job_id)
            || typeof receipt.job_status!=='string' || receipt.job_status.length>80) return send(res,502,{error:'invalid_response'})
        return send(res,200,{status:'started',project_id:receipt.project_id,mission_id:receipt.mission_id,job_id:receipt.job_id,job_status:receipt.job_status})
      }
      if (req.url === '/v1/missions/start-provider') {
        if (!options.startProviderMission) return send(res,503,{error:'operation_unavailable'})
        if (Object.keys(input).some(key=>!['request_id','request'].includes(key))
            || typeof input.request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
            || !input.request || typeof input.request !== 'object' || Array.isArray(input.request)) return send(res,400,{error:'invalid_request'})
        const result = await options.startProviderMission({request_id:input.request_id,request:input.request},control)
        if (!result || typeof result !== 'object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt = result as Record<string,unknown>
        if (receipt.status === 'cancelled') return send(res,200,{status:'cancelled'})
        if (receipt.status !== 'started' || typeof receipt.project_id !== 'string' || !PROJECT_ID.test(receipt.project_id)
            || typeof receipt.mission_id !== 'string' || !MISSION_ID.test(receipt.mission_id)
            || typeof receipt.job_id !== 'string' || !MISSION_ID.test(receipt.job_id)
            || typeof receipt.job_status !== 'string' || receipt.job_status.length>80) return send(res,502,{error:'invalid_response'})
        return send(res,200,{status:'started',project_id:receipt.project_id,mission_id:receipt.mission_id,job_id:receipt.job_id,job_status:receipt.job_status})
      }
      if (req.url === '/v1/missions/start-acp') {
        const keys = ['request_id','project_id','goal','acceptance_criteria','executor_profile_id','reviewer_profile_id']
        if (Object.keys(input).some(key=>!keys.includes(key)) || typeof input.project_id !== 'string' || !PROJECT_ID.test(input.project_id)
            || typeof input.request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
            || typeof input.goal !== 'string' || !input.goal.trim() || input.goal.length>8000
            || typeof input.executor_profile_id !== 'string' || !/^parallax-acp-[a-f0-9]{32}$/.test(input.executor_profile_id)
            || typeof input.reviewer_profile_id !== 'string' || !/^parallax-acp-[a-f0-9]{32}$/.test(input.reviewer_profile_id)
            || input.executor_profile_id === input.reviewer_profile_id
            || (input.acceptance_criteria !== undefined && (!Array.isArray(input.acceptance_criteria) || input.acceptance_criteria.length>10
              || input.acceptance_criteria.some(item=>typeof item!=='string'||!item.trim()||item.length>2000)))) return send(res,400,{error:'invalid_request'})
        const result = await options.startAcpMission(input,control)
        if (!result || typeof result !== 'object' || Array.isArray(result)) return send(res,502,{error:'invalid_response'})
        const receipt = result as Record<string,unknown>
        if (receipt.status === 'cancelled') return send(res,200,{status:'cancelled'})
        if (receipt.status !== 'started' || receipt.project_id !== input.project_id || typeof receipt.mission_id !== 'string'
            || !MISSION_ID.test(receipt.mission_id) || typeof receipt.job_id !== 'string' || !MISSION_ID.test(receipt.job_id)
            || typeof receipt.job_status !== 'string' || receipt.job_status.length>80) return send(res,502,{error:'invalid_response'})
        return send(res,200,{status:'started',project_id:receipt.project_id,mission_id:receipt.mission_id,job_id:receipt.job_id,job_status:receipt.job_status})
      }
      if (req.url === '/v1/missions/list') {
        if (Object.keys(input).some(key=>!['project_id','limit','cursor'].includes(key))
            || typeof input.project_id !== 'string' || !PROJECT_ID.test(input.project_id)
            || !Number.isInteger(input.limit) || Number(input.limit)<1 || Number(input.limit)>200
            || (input.cursor !== undefined && (typeof input.cursor !== 'string' || !/^\d{1,16}$/.test(input.cursor)))) return send(res,400,{error:'invalid_request'})
        const result = await options.listMissions({project_id:input.project_id,limit:Number(input.limit),...(typeof input.cursor === 'string'?{cursor:input.cursor}:{})})
        return send(res,200,publicMissionList(result,input.project_id))
      }
      if (Object.keys(input).some(key=>!['project_id','mission_id'].includes(key))
          || typeof input.project_id !== 'string' || !PROJECT_ID.test(input.project_id)
          || typeof input.mission_id !== 'string' || !MISSION_ID.test(input.mission_id)) return send(res,400,{error:'invalid_request'})
      return send(res,200,publicMissionStatus(await options.missionStatus({project_id:input.project_id,mission_id:input.mission_id}),input.project_id,input.mission_id))
    } catch (error) {
      const status = Number((error as {status?:unknown})?.status)
      return send(res,Number.isInteger(status)&&status>=400&&status<500?status:400,{error:'request_failed'})
    } finally {
      req.off('aborted',abortOnDisconnect)
      res.off('close',abortOnDisconnect)
      active--
    }
  })
  server.maxConnections = MAX_IN_FLIGHT
  await new Promise<void>((resolveListen,reject) => {
    server.once('error',reject)
    server.listen(0,'127.0.0.1',()=>{server.off('error',reject);resolveListen()})
  })
  const address = server.address()
  if (!address || typeof address === 'string') { await new Promise<void>(resolveClose=>server.close(()=>resolveClose())); throw new Error('MCP runtime bridge failed to bind loopback') }
  const descriptor = {version:1, url:`http://127.0.0.1:${address.port}`, token}
  await mkdir(dirname(descriptorPath),{recursive:true})
  const tempPath = join(dirname(descriptorPath),`.dz23-mcp-runtime-${randomBytes(8).toString('hex')}.tmp`)
  try {
    await writeFile(tempPath,JSON.stringify(descriptor),{flag:'wx',mode:0o600})
    await rename(tempPath,descriptorPath)
  } catch (error) {
    await rm(tempPath,{force:true}).catch(()=>undefined)
    await new Promise<void>(resolveClose=>server.close(()=>resolveClose()))
    throw error
  }
  return {
    async close() {
      await new Promise<void>((resolveClose,rejectClose)=>server.close(error=>error?rejectClose(error):resolveClose()))
      const current = await readFile(descriptorPath,'utf8').catch(()=> '')
      if (current === JSON.stringify(descriptor)) await rm(descriptorPath,{force:true})
    },
    descriptorPath,
  }
}
