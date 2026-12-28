import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ProgressNotificationSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { TEST_KEY, startMockServer, type MockServer } from '../../scripts/mock-llm-server.mjs'
import { KeyStore } from '../main/backend'
import { plainSeal } from '../server/system'
import { createParallaxServer, type ParallaxServer, type ParallaxServerOptions } from './server'

let mock: MockServer
let dir: string
const open: Array<{ parallax: ParallaxServer; client: Client }> = []

// Nothing on these ports, so the local providers count as not running.
const CLOSED = 'http://127.0.0.1:9/v1'
const providerMissionRequest = {
  project_id:`parallax-${'a'.repeat(32)}`,
  goal:'Run a bounded implementation and independent review.',
  acceptance_criteria:['The assigned change is reviewed.'],
  plan:{nodes:[
    {id:'implement',role:'worker',prompt:'Implement the requested bounded change.',task_type:'code',executor:'delegate',target:'openai:gpt-test'},
    {id:'review',role:'reviewer',prompt:'Review the implementation independently.',task_type:'review',executor:'delegate',target:'anthropic:claude-test',depends_on:['implement']},
  ]},
  targets:[
    {providerId:'openai',model:'gpt-test',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
    {providerId:'anthropic',model:'claude-test',baseURL:'https://api.anthropic.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
  ],
  dailyLimitUsd:0.10,callLimitUsd:0.05,maxCalls:2,routingMode:'manual',
}

function baseEnv(): NodeJS.ProcessEnv {
  return {
    PARALLAX_ANTHROPIC_BASE_URL: mock.origin,
    PARALLAX_ANTHROPIC_API_KEY: TEST_KEY,
    PARALLAX_OPENAI_BASE_URL: `${mock.origin}/v1`,
    PARALLAX_OPENAI_API_KEY: TEST_KEY,
    PARALLAX_OLLAMA_BASE_URL: CLOSED,
    PARALLAX_LMSTUDIO_BASE_URL: CLOSED,
  }
}

async function connect(options: ParallaxServerOptions & { clientName?: string } = {}) {
  const { clientName = 'parallax-test', ...serverOptions } = options
  const dataDir = serverOptions.dataDir ?? (await mkdtemp(join(dir, 'data-')))
  const parallax = createParallaxServer({ env: baseEnv(), dataDir, openUrl: async () => undefined, waitMs: 20_000, ...serverOptions })
  const client = new Client({ name: clientName, version: '1.0.0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await parallax.server.connect(serverSide)
  await client.connect(clientSide)
  open.push({ parallax, client })
  return { parallax, client, dataDir }
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult
  const text = result.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n')
  return { text, isError: result.isError === true }
}

beforeAll(async () => {
  mock = await startMockServer({ port: 0 })
  dir = await mkdtemp(join(tmpdir(), 'parallax-mcp-'))
})

afterEach(async () => {
  for (const { parallax, client } of open.splice(0)) {
    await client.close()
    await parallax.close()
  }
})

afterAll(async () => {
  await mock.close()
  await rm(dir, { recursive: true, force: true })
})

describe('Parallax MCP server', () => {
  it('requests one stored result through the consented desktop route',async()=>{
    const calls:unknown[]=[]
    const {client}=await connect({runtimeBridge:{readStoredResult:async (input:unknown)=>{
      calls.push(input);return {status:'read',content:'local result'}
    }} as unknown as import('./runtime-bridge').ParallaxRuntimeBridge})
    const result=await call(client,'provider_result_read',{result_id:'a'.repeat(16)})
    expect(result.isError).toBe(false)
    expect(result.text).toContain('local result')
    expect(calls).toEqual([{request_id:expect.any(String),result_id:'a'.repeat(16)}])
    expect((await call(client,'provider_result_read',{result_id:'../other'})).isError).toBe(true)
    expect(calls).toHaveLength(1)
  })
  it('synthesizes supplied reviews locally and rejects invalid opinions', async () => {
    const received:unknown[] = []
    const {client}=await connect({runtimeBridge:{synthesizeReviews:async (input:unknown)=>{
      received.push(input)
      return {decision:'divergent',auto_merge:false}
    }} as unknown as import('./runtime-bridge').ParallaxRuntimeBridge})
    const opinions=[{reviewer:'a',verdict:'approve'},{reviewer:'b',verdict:'reject'}]
    const result=await call(client,'review_synthesize',{opinions})
    expect(result.isError).toBe(false)
    expect(result.text).toContain('divergent')
    expect(received).toEqual([{opinions}])
    expect((await call(client,'review_synthesize',{opinions:[{reviewer:'a',verdict:'invented'}]})).isError).toBe(true)
    expect(received).toHaveLength(1)
  })
  it('analyzes original mission requests without dispatching a runtime mission', async () => {
    const { client } = await connect()
    const result = await call(client,'mission_start_analyze',{
      goal:'Review',plan:{nodes:[{id:'review',prompt:'Review',role:'reviewer',executor:'cli',cli_id:'codex'}]},
    })
    expect(result.isError).toBe(false)
    expect(JSON.parse(result.text)).toMatchObject({contract_valid:true,executable:false,execution_performed:false})
    const invalid = await call(client,'mission_start_analyze',{goal:'Review',plan:{nodes:[
      {id:'review',prompt:'Review',executor:'cli',cli_id:'--unsafe'},
    ]}})
    expect(invalid.isError).toBe(true)
  })
  it('offers chat and unified desktop mission tools', async () => {
    const providerRequests:unknown[]=[]
    const { client } = await connect({runtimeBridge:{
      listProjects:async()=>({projects:[{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',name:'Example',available:true}]}),
      initializeProject:async input=>({project_id:input.project_id,status:'initialized'}),
      listCliInventory:async()=>({agents:[{id:'gemini',aliases:['gemini'],label:'Gemini CLI',category:'official',installed:true,text_response_adapter:false,agent_task_adapter:false,matches:[{alias:'gemini',executable:'gemini.cmd'}],capability:'discovery_only',authentication_state:'not_checked',task_adapter_state:'unavailable',verification_state:'not_run',next_check:'task_adapter_and_policy_verification_required',status:'cli_detected_task_execution_unavailable'}]}),
      listAcpProfiles:async()=>({profiles:[{id:`parallax-acp-${'b'.repeat(32)}`,version:'1.0'}]}),
      providerInventory:async()=>({providers:[{name:'OpenAI',auth_type:'oauth',protocol:'responses',auth_status:{connected:true},models:[{id:'gpt-test',label:'GPT Test'}]}],models:[{value:'OpenAI/gpt-test',label:'GPT Test Â· OpenAI'}],active_model:'OpenAI/gpt-test',model_count:1}),
      providerCatalog:async()=>({providers:[{id:'openai',label:'OpenAI',auth_mode:'api_key',protocol:'chat',models:[{id:'gpt-test',label:'GPT Test'}]}]}),
      providerGatewayStatus:async()=>({running:false,requests:0,errors:0,average_latency_ms:0,uptime_seconds:0}),
      verifyModel:async input=>({status:'verified',inference_verified:true,provider:'openai',model:'gpt-test',verified_at:'2026-12-22T18:00:00.000Z',latency_ms:8,estimated_cost_usd:0.0001,expected_reply:true,request_id:input.request_id}),
      executeConsentedBillableTool:async input=>({tool:input.tool,arguments:input.arguments,consent_required:true}),
      listDesktopTargets:async()=>({targets:[{id:'claude_code',name:'Claude Code',description:'Terminal e IDEs',protocol:'anthropic',installed:true,connected:false,gateway_running:false}]}),
      changeDesktopTarget:async input=>({status:input.action==='connect'?'connected':'disconnected',...input}),
      beginProviderOAuth:async input=>({status:'started',...input,source:'codex'}),
      cancelProviderOAuth:async input=>({status:'cancelled',...input}),
      listMissions:async input=>({missions:[{project_id:input.project_id,mission_id:'mission-1'}]}),
      missionStatus:async input=>({project_id:input.project_id,mission_id:input.mission_id,status:'paused'}),
      startProviderMission:async input=>{
        providerRequests.push(input)
        return {status:'started',project_id:String(input.request.project_id),mission_id:'mcp-provider',job_id:'job-provider',job_status:'queued'}
      },
      startAcpMission:async input=>({status:'started',project_id:(input as any).project_id,mission_id:'mission-started',job_id:'job-started',job_status:'queued'}),
      pauseMission:async input=>({status:'running',...input,job_id:`job-${'1'.repeat(36)}`,pause_requested:true}),
      resumeMission:async input=>({status:'resumed',...input,job_id:`job-${'2'.repeat(36)}`,job_status:'queued'}),
      cancelMission:async input=>({status:'cancelled',...input}),
      inspectAgentRuntimeTool:async input=>input.tool==='account_status'
        ? {accounts:[{provider:'codex-cli',label:'OpenAI Codex',installed:true,logged_in:true,selected:false}],discovered:[],selection:'off',gateways:[],order:'local first',note:'No model calls.'}
        : input.tool==='mission_pause'?{job_id:input.arguments.job_id,status:'running',pause_requested:true}
          : input.tool==='mission_resume'?{job_id:`job-${'3'.repeat(36)}`,project_id:'project-workspace-a',mission_id:'mission-resumed',status:'queued',lease_token:'new-fixture-lease-token'}
        : input.tool==='mission_cancel'?{job_id:input.arguments.job_id,status:'cancelled'}
        : input.tool==='mission_claim'?{project_id:'runtime-project-a',mission_id:input.arguments.mission_id,status:'claimed',lease_token:'fixture-lease-token'}
            : input.tool==='mission_release'?{project_id:'runtime-project-a',mission_id:input.arguments.mission_id,status:'released'}
              : input.tool==='mission_staged_proposals'?{project_id:'runtime-project-a',mission_id:input.arguments.mission_id,proposal_digest:'a'.repeat(64),proposals:[]}
                : input.tool==='mission_staged_proposal_read'?{mission_id:input.arguments.mission_id,content_base64:'c2FmZQ==',sha256:'b'.repeat(64)}
                  : input.tool==='mission_staged_proposals_discard'?{discarded:true,proposal_digest:input.arguments.expected_digest,files:['src/a.ts']}
        : {tool:input.tool,arguments:input.arguments,provider_calls:0},
      inspectWorkspace:async input=>input.tool==='workspace_read'
        ? {workspace:'C:\\private\\project',path:String(input.arguments.path??'.'),content:'safe text'}
        : input.tool==='workspace_search'
          ? {workspace:'C:\\private\\project',query:input.arguments.query,results:[{path:'src/file.ts',line:2,text:'safe hit'}],files_scanned:4}
          : {operation:String(input.arguments.operation??'status'),output:' M src/file.ts'},
    }})
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['account_status', 'acp_profiles', 'ask_models', 'budget_reservations_list', 'budget_system_reconcile', 'budget_system_reconcile_decide', 'budget_system_reservations_list', 'cli_inventory', 'cli_mission_patch_audit_start', 'cli_mission_patch_read', 'cli_mission_patch_start', 'cli_mission_review_start', 'configure_keys', 'consensus', 'context_handoff_create', 'context_handoff_inspect', 'conversation_history_read', 'conversation_history_request', 'conversation_history_revoke', 'cost_estimate', 'delegate', 'desktop_target_action', 'desktop_targets', 'discover_models', 'get_results', 'git_readonly', 'group_discussion', 'handoff_export', 'health_check', 'job_snapshot_v1', 'list_models', 'list_projects', 'memory_checkpoint', 'memory_erase_confirm', 'memory_erase_preview', 'mission_cancel', 'mission_claim', 'mission_list', 'mission_pause', 'mission_release', 'mission_resume', 'mission_staged_proposal_read', 'mission_staged_proposals', 'mission_staged_proposals_discard', 'mission_start_acp', 'mission_start_analyze', 'mission_start_original', 'mission_start_provider', 'mission_status', 'mission_status_job', 'mission_task_dlq_redrive', 'mission_task_dlq_redrive_preview', 'mission_task_reconciliation_decide', 'mission_task_reconciliation_open', 'mission_task_reconciliation_preview', 'mission_task_reconciliation_redrive', 'patch_validate', 'patch_validate_approve', 'patch_validate_cancel', 'patch_validate_status', 'playbook_get', 'project_init', 'project_inspect', 'provider_catalog', 'provider_gateway_status', 'provider_inventory', 'provider_oauth_begin', 'provider_oauth_cancel', 'provider_result_delete', 'provider_result_export', 'provider_result_read', 'provider_result_save', 'provider_results_list', 'provider_results_policy_get', 'provider_results_policy_set', 'provider_routing_policy_get', 'provider_routing_policy_set', 'review_analyze', 'review_synthesize', 'routing_explain', 'runtime_mission_list', 'swarm_run', 'verify_model', 'workspace_read', 'workspace_search'])
    const delegateTool=tools.find(t=>t.name==='delegate')!
    expect(delegateTool.inputSchema.required).toContain('prompt')
    type Dz23Tool={name:string;inputSchema:{properties?:Record<string,unknown>;required?:string[]}}
    // @ts-expect-error The private runtime package is JavaScript and does not publish TS declarations.
    const {buildTools:buildDz23Tools}=await import('../../integrations/agents-runtime/src/tools.js') as {buildTools:()=>Dz23Tool[]}
    const dz23Tools=new Map(buildDz23Tools().map(tool=>[tool.name,tool]))
    for(const name of ['delegate','consensus','swarm_run']) {
      const publicSchema=tools.find(tool=>tool.name===name)?.inputSchema as {properties?:Record<string,unknown>;required?:string[]}
      const sourceSchema=dz23Tools.get(name)?.inputSchema as {properties?:Record<string,unknown>;required?:string[]}
      expect(Object.keys(publicSchema.properties??{}).sort(),`${name} property parity`).toEqual(Object.keys(sourceSchema.properties??{}).sort())
      expect([...(publicSchema.required??[])].sort(),`${name} required-field parity`).toEqual([...(sourceSchema.required??[])].sort())
    }
    const dispatched=await call(client,'delegate',{prompt:'Review this change',project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',idempotency_key:'review-task-2026-01'})
    expect(dispatched.isError).toBe(false)
    expect(JSON.parse(dispatched.text)).toMatchObject({tool:'delegate',consent_required:true,arguments:{prompt:'Review this change',project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',idempotency_key:'review-task-2026-01'}})
    const oauthBeginTool=tools.find(t=>t.name==='provider_oauth_begin')!
    const oauthCancelTool=tools.find(t=>t.name==='provider_oauth_cancel')!
    expect(oauthBeginTool.inputSchema.required).toEqual(expect.arrayContaining(['request_id','provider_name']))
    expect(oauthCancelTool.inputSchema.required).toEqual(expect.arrayContaining(['request_id','provider_name']))
    expect(oauthBeginTool.description).toContain('does not survive an app restart')
    expect(oauthCancelTool.description).toContain('requests that did not start the flow cannot cancel it')
    const providerMissionTool=tools.find(t=>t.name==='mission_start_provider')!
    expect(providerMissionTool.inputSchema.required).toEqual(expect.arrayContaining(['request_id','request']))
    expect(client.getInstructions()).toContain('Never ask the user to paste an API key')
    expect(client.getInstructions()).toContain('only after the desktop app displays and receives the owner\'s explicit consent')
    const profiles=await call(client,'acp_profiles')
    expect(profiles.text).toContain('parallax-acp-')
    const projects=await call(client,'list_projects')
    expect(projects.isError).toBe(false)
    expect(projects.text).toContain('Example')
    const initialized=await call(client,'project_init',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',repository:'https://example.invalid/repo',branch:'feature/test'})
    expect(initialized.isError).toBe(false)
    expect(initialized.text).toContain('initialized')
    expect(initialized.text).not.toContain('example.invalid')
    const patchApproval=await call(client,'patch_validate_approve',{patch:'diff --git a/src/a.ts b/src/a.ts\n',command:'npm test',timeout_ms:30000})
    expect(patchApproval.isError).toBe(false)
    expect(JSON.parse(patchApproval.text)).toEqual({tool:'patch_validate_approve',arguments:{patch:'diff --git a/src/a.ts b/src/a.ts\n',command:'npm test',timeout_ms:30000},provider_calls:0})
    const patchRun=await call(client,'patch_validate',{patch:'diff --git a/src/a.ts b/src/a.ts\n',command:'npm test',approval_token:'a'.repeat(32),timeout_ms:30000})
    expect(patchRun.isError).toBe(false)
    expect(JSON.parse(patchRun.text)).toMatchObject({tool:'patch_validate',arguments:{patch:'diff --git a/src/a.ts b/src/a.ts\n',command:'npm test',approval_token:'a'.repeat(32),timeout_ms:30000}})
    const patchStatus=await call(client,'patch_validate_status',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',job_id:`job-${'1'.repeat(36)}`})
    expect(JSON.parse(patchStatus.text)).toMatchObject({tool:'patch_validate_status'})
    const patchCancel=await call(client,'patch_validate_cancel',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',job_id:`job-${'1'.repeat(36)}`})
    expect(JSON.parse(patchCancel.text)).toMatchObject({tool:'patch_validate_cancel'})
    const providerMission=await call(client,'mission_start_provider',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',request:providerMissionRequest})
    expect(providerMission.isError).toBe(false)
    expect(providerMission.text).toContain('mcp-provider')
    const invalidProviderMission=await call(client,'mission_start_provider',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ed',request:{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',goal:'incomplete'}})
    expect(invalidProviderMission.isError).toBe(true)
    expect(providerRequests).toHaveLength(1)
    const inventory=await call(client,'cli_inventory')
    expect(inventory.isError).toBe(false)
    expect(inventory.text).toContain('discovery_only')
    expect(inventory.text).toContain('agent_task_adapter')
    const providers=await call(client,'provider_inventory')
    expect(providers.isError).toBe(false)
    expect(providers.text).toContain('gpt-test')
    const catalog=await call(client,'provider_catalog')
    expect(catalog.text).toContain('OpenAI')
    expect(tools.find(t=>t.name==='provider_catalog')?.annotations?.readOnlyHint).toBe(true)
    const gateway=await call(client,'provider_gateway_status')
    expect(gateway.text).toContain('average_latency_ms')
    expect(tools.find(t=>t.name==='provider_gateway_status')?.annotations?.readOnlyHint).toBe(true)
    const verification=await call(client,'verify_model',{request_id:'123e4567-e89b-42d3-a456-426614174000',target:'openai:gpt-test',confirm_billable:true,
      base_url:'https://api.openai.com/v1',auth_source:'oauth',input_price_per_million_usd:1,output_price_per_million_usd:2})
    expect(verification.isError).toBe(false)
    expect(JSON.parse(verification.text)).toMatchObject({status:'verified',inference_verified:true,provider:'openai',model:'gpt-test'})
    expect(tools.find(t=>t.name==='verify_model')?.description).toContain('not a provider invoice cap')
    const targets=await call(client,'desktop_targets')
    expect(targets.isError).toBe(false)
    expect(targets.text).toContain('Claude Code')
    expect(tools.find(t=>t.name==='desktop_targets')?.annotations?.readOnlyHint).toBe(true)
    const targetAction=await call(client,'desktop_target_action',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',target_id:'codex',action:'connect'})
    expect(targetAction.isError).toBe(false)
    expect(targetAction.text).toContain('connected')
    expect(tools.find(t=>t.name==='desktop_target_action')?.inputSchema.required).toEqual(expect.arrayContaining(['request_id','target_id','action']))
    const oauth=await call(client,'provider_oauth_begin',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',provider_name:'OpenAI'})
    expect(oauth.isError).toBe(false)
    expect(oauth.text).toContain('started')
    const oauthCancel=await call(client,'provider_oauth_cancel',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',provider_name:'OpenAI'})
    expect(oauthCancel.text).toContain('cancelled')
    const missions=await call(client,'mission_list',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'})
    expect(missions.isError).toBe(false)
    expect(missions.text).toContain('mission-1')
    const status=await call(client,'mission_status',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',mission_id:'mission-1'})
    expect(status.isError).toBe(false)
    expect(status.text).toContain('paused')
    const costEstimate=await call(client,'cost_estimate',{tool:'delegate',prompt:'review this patch'})
    expect(costEstimate.isError).toBe(false)
    expect(costEstimate.text).toContain('provider_calls')
    const routing=await call(client,'routing_explain',{task_type:'review',complexity_signals:{filesTouched:4,priorFailures:1}})
    expect(routing.isError).toBe(false)
    expect(routing.text).toContain('routing_explain')
    const jobStatus=await call(client,'mission_status_job',{job_id:'job-test-1',project_id:'project-a',mission_id:'mission-a'})
    expect(jobStatus.isError).toBe(false)
    expect(jobStatus.text).toContain('mission_status_job')
    const claimed=await call(client,'mission_claim',{mission_id:'mission-a',identity:'codex',lease_ms:300000})
    expect(claimed.isError).toBe(false)
    expect(claimed.text).toContain('fixture-lease-token')
    const released=await call(client,'mission_release',{mission_id:'mission-a',token:'fixture-lease-token'})
    expect(released.isError).toBe(false)
    expect(released.text).toContain('released')
    const proposalManifest=await call(client,'mission_staged_proposals',{mission_id:'mission-a'})
    expect(proposalManifest.isError).toBe(false)
    expect(proposalManifest.text).toContain('proposal_digest')
    const proposalPart=await call(client,'mission_staged_proposal_read',{mission_id:'mission-a',task_id:'task-a',path:'src/a.ts',part:'proposal'})
    expect(proposalPart.isError).toBe(false)
    expect(proposalPart.text).toContain('content_base64')
    const proposalDiscard=await call(client,'mission_staged_proposals_discard',{mission_id:'mission-a',expected_digest:'a'.repeat(64)})
    expect(proposalDiscard.isError).toBe(false)
    expect(proposalDiscard.text).toContain('discarded')
    const reservations=await call(client,'budget_reservations_list',{limit:10,offset:0})
    expect(reservations.isError).toBe(false)
    expect(reservations.text).toContain('budget_reservations_list')
    const handoff=await call(client,'handoff_export',{project_id:'project-a',mission_id:'mission-a'})
    expect(handoff.text).toContain('handoff_export')
    const playbook=await call(client,'playbook_get',{name:'audit_project',arguments:{goal:'inspect'}})
    expect(playbook.text).toContain('playbook_get')
    const accounts=await call(client,'account_status')
    expect(accounts.text).toContain('codex-cli')
    expect(accounts.text).toContain('No model calls')
    expect(tools.find(t=>t.name==='account_status')?.annotations?.readOnlyHint).toBe(true)
    expect(tools.find(t=>t.name==='account_status')?.description).toContain('built-in authentication-status command')
    expect(tools.find(t=>t.name==='cost_estimate')?.annotations?.readOnlyHint).toBe(true)
    expect(tools.find(t=>t.name==='routing_explain')?.annotations?.readOnlyHint).toBe(true)
    const started=await call(client,'mission_start_acp',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',goal:'Implement and independently review this task',
      executor_profile_id:`parallax-acp-${'b'.repeat(32)}`,reviewer_profile_id:`parallax-acp-${'c'.repeat(32)}`})
    expect(started.isError).toBe(false)
    expect(started.text).toContain('mission-started')
    const adaptive=await call(client,'mission_start_acp',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ed',project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',goal:'Route the local task by complexity',
      routing_mode:'adaptive',candidate_profile_ids:[`parallax-acp-${'b'.repeat(32)}`,`parallax-acp-${'c'.repeat(32)}`]})
    expect(adaptive.isError).toBe(false)
    expect(adaptive.text).toContain('mission-started')
    const invalid=await call(client,'mission_start_acp',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',goal:'Invalid duplicate profile selection',
      executor_profile_id:`parallax-acp-${'b'.repeat(32)}`,reviewer_profile_id:`parallax-acp-${'b'.repeat(32)}`})
    expect(invalid.isError).toBe(true)
    const duplicateAdaptive=await call(client,'mission_start_acp',{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ee',project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',goal:'Invalid duplicate candidate',
      routing_mode:'adaptive',candidate_profile_ids:[`parallax-acp-${'b'.repeat(32)}`,`parallax-acp-${'b'.repeat(32)}`]})
    expect(duplicateAdaptive.isError).toBe(true)
    const paused=await call(client,'mission_pause',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',mission_id:'mission-started'})
    const resumed=await call(client,'mission_resume',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',mission_id:'mission-started'})
    const cancelled=await call(client,'mission_cancel',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',mission_id:'mission-started'})
    expect(paused.text).toContain('pause_requested')
    expect(resumed.text).toContain('resumed')
    expect(cancelled.text).toContain('cancelled')
    const runtimeJobCancelled=await call(client,'mission_cancel',{job_id:'job-runtime-1',lease_token:'bounded-fixture-lease-token'})
    expect(runtimeJobCancelled.isError).toBe(false)
    expect(runtimeJobCancelled.text).toContain('job-runtime-1')
    expect(runtimeJobCancelled.text).toContain('cancelled')
    expect(runtimeJobCancelled.text).not.toContain('bounded-fixture-lease-token')
    const runtimeJobPaused=await call(client,'mission_pause',{job_id:'job-runtime-2',lease_token:'bounded-fixture-lease-token'})
    expect(runtimeJobPaused.isError).toBe(false)
    const runtimeJobResumed=await call(client,'mission_resume',{job_id:'job-runtime-paused',lease_token:'bounded-fixture-lease-token'})
    expect(runtimeJobResumed.isError).toBe(false)
    expect(runtimeJobResumed.text).toContain(`job-${'3'.repeat(36)}`)
    expect(runtimeJobResumed.text).toContain('new-fixture-lease-token')
    expect(runtimeJobResumed.text).not.toContain('bounded-fixture-lease-token')
    expect(runtimeJobPaused.text).toContain('job-runtime-2')
    expect(runtimeJobPaused.text).toContain('pause_requested')
    expect(runtimeJobPaused.text).not.toContain('bounded-fixture-lease-token')
    const invalidCancel=await call(client,'mission_cancel',{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'})
    expect(invalidCancel.isError).toBe(true)
    const projectId='parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const file=await call(client,'workspace_read',{project_id:projectId,path:'src/file.ts'})
    expect(file.isError).toBe(false)
    expect(file.text).toContain('safe text')
    expect(file.text).not.toContain('C:\\private')
    const search=await call(client,'workspace_search',{project_id:projectId,query:'safe'})
    expect(search.isError).toBe(false)
    expect(search.text).toContain('src/file.ts')
    const git=await call(client,'git_readonly',{project_id:projectId,operation:'status'})
    expect(git.isError).toBe(false)
    expect(git.text).toContain('src/file.ts')
  })

  it('inspects a registered project through MCP and rejects invalid identifiers',async()=>{
    const project_id='parallax-'+'a'.repeat(32)
    const calls:string[]=[]
    const {client}=await connect({runtimeBridge:{
      inspectProject:async (id:string)=>{calls.push(id);return {project_id:id,repository:{status:'git',branch:'main',head:'b'.repeat(40),changed:2}}},
    } as never})
    const result=await call(client,'project_inspect',{project_id})
    expect(result.isError).toBe(false)
    expect(result.text).toContain('main')
    expect(calls).toEqual([project_id])
    await call(client,'project_inspect',{project_id:'../outside'})
    expect(calls).toEqual([project_id])
  })

  it('propagates a cancelled MCP lifecycle call into the desktop bridge',async()=>{
    let reached!:()=>void
    let signal!:AbortSignal
    const started=new Promise<void>(resolve=>{reached=resolve})
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),
      cancelMission:async(_input,control)=>{
        signal=control?.signal as AbortSignal
        reached()
        return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
      },
      inspectWorkspace:async()=>({}),providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),
      changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),
    }})
    const abort=new AbortController()
    const pending=client.callTool({name:'mission_cancel',arguments:{project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',mission_id:'mission-1'}},undefined,{signal:abort.signal})
    await started
    abort.abort()
    await expect(pending).rejects.toThrow(/AbortError/)
    expect(signal.aborted).toBe(true)
  })

  it('exposes read-only reconciliation previews without accepting a caller-selected project',async()=>{
    const calls:Array<{tool:string;arguments:Record<string,unknown>}> = []
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async input=>{calls.push(input);return {ok:true}}
    }})
    const args={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,plan_hash:'a'.repeat(64),expected_sequence:7}
    expect((await call(client,'mission_task_reconciliation_preview',args)).isError).not.toBe(true)
    expect((await call(client,'mission_task_dlq_redrive_preview',{...args,nodes:[{id:'task-a',prompt:'review'}]})).isError).not.toBe(true)
    expect(calls.map(x=>x.tool)).toEqual(['mission_task_reconciliation_preview','mission_task_dlq_redrive_preview'])
    expect(calls.every(x=>!Object.hasOwn(x.arguments,'project_id'))).toBe(true)
    expect((await call(client,'mission_task_reconciliation_preview',{...args,project_id:'project-other'})).isError).not.toBe(true)
    expect(calls.at(-1)?.arguments).toEqual(args)
  })

  it('routes a bounded mission memory checkpoint into the selected runtime scope',async()=>{
    const calls:Array<{tool:string;arguments:Record<string,unknown>}> = []
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async input=>{calls.push(input);return {saved:true}}
    }})
    const result=await call(client,'memory_checkpoint',{mission_id:'mission-a',lease_token:'fixture-lease-token',summary:'Focused verification passed',next_action:'Continue the public MCP parity crosswalk',completed_tasks:['Add checkpoint MCP tool']})
    expect(result.isError).not.toBe(true)
    expect(calls).toEqual([{tool:'memory_checkpoint',arguments:{mission_id:'mission-a',lease_token:'fixture-lease-token',summary:'Focused verification passed',next_action:'Continue the public MCP parity crosswalk',completed_tasks:['Add checkpoint MCP tool']}}])
    expect((await call(client,'memory_checkpoint',{mission_id:'mission-a',project_id:'other'})).isError).not.toBe(true)
    expect(Object.hasOwn(calls.at(-1)!.arguments,'project_id')).toBe(false)
    expect((await call(client,'budget_system_reservations_list',{limit:10,offset:5})).isError).not.toBe(true)
    expect(calls.at(-1)).toEqual({tool:'budget_system_reservations_list',arguments:{limit:10,offset:5}})
    expect((await call(client,'budget_system_reservations_list',{limit:201})).isError).toBe(true)
  })

  it('exposes system reconciliation requests with exact decision and usage shapes',async()=>{
    const calls:Array<{tool:string;arguments:Record<string,unknown>}> = []
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async input=>{calls.push(input);return {recorded:true}}
    }})
    const base={attempt_id:'attempt-a',provider_call_id:'call-a',reservation_id:'reserve-a',expected_event_digest:'a'.repeat(64),evidence_kind:'provider_receipt',evidence_digest:'b'.repeat(64)}
    expect((await call(client,'budget_system_reconcile',{action_id:'review-a',...base})).isError).not.toBe(true)
    expect((await call(client,'budget_system_reconcile_decide',{action_id:'decision-a',resolves_action_id:'review-a',...base,expected_open_digest:'c'.repeat(64),decision:'confirmed_not_applied'})).isError).not.toBe(true)
    const usage={input_tokens:3,output_tokens:2,total_tokens:5,reported_cost_usd:0.001,cost_source:'provider_usage'}
    expect((await call(client,'budget_system_reconcile_decide',{action_id:'decision-b',resolves_action_id:'review-a',...base,expected_open_digest:'c'.repeat(64),decision:'confirmed_applied',usage})).isError).not.toBe(true)
    expect((await call(client,'budget_system_reconcile_decide',{action_id:'decision-c',resolves_action_id:'review-a',...base,expected_open_digest:'c'.repeat(64),decision:'confirmed_applied'})).isError).toBe(true)
    expect((await call(client,'budget_system_reconcile_decide',{action_id:'decision-d',resolves_action_id:'review-a',...base,expected_open_digest:'c'.repeat(64),decision:'confirmed_not_applied',usage})).isError).toBe(true)
    expect(calls.map(entry=>entry.tool)).toEqual(['budget_system_reconcile','budget_system_reconcile_decide','budget_system_reconcile_decide'])
  })

  it('exposes project reconciliation opening and terminal approval with bounded fields',async()=>{
    const calls:Array<{tool:string;arguments:Record<string,unknown>}> = []
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async input=>{calls.push(input);return {recorded:true}}
    }})
    const common={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,
      plan_hash:'a'.repeat(64),expected_sequence:7,expected_call_set_digest:'b'.repeat(64),reason:'provider receipt reviewed',
      evidence_kind:'provider_receipt',evidence_digest:'c'.repeat(64)}
    expect((await call(client,'mission_task_reconciliation_open',{...common,action_id:'review-a'})).isError).not.toBe(true)
    expect((await call(client,'mission_task_reconciliation_decide',{...common,action_id:'decision-a',resolves_action_id:'review-a',
      expected_open_digest:'d'.repeat(64),decision:'confirmed_not_applied'})).isError).not.toBe(true)
    expect((await call(client,'mission_task_reconciliation_decide',{...common,action_id:'decision-b',resolves_action_id:'review-a',
      expected_open_digest:'d'.repeat(64),decision:'confirmed_applied'})).isError).toBe(true)
    expect(calls.map(entry=>entry.tool)).toEqual(['mission_task_reconciliation_open','mission_task_reconciliation_decide'])
    expect(calls[0].arguments).not.toHaveProperty('project_id')
  })

  it('exposes memory erasure preview and requires a challenge for the destructive call',async()=>{
    const calls:Array<{tool:string;arguments:Record<string,unknown>}> = []
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async input=>{calls.push(input);return input.tool==='memory_erase_preview'?{challenge:'x'.repeat(32),blocked:true}:{erased:true}}
    }})
    expect((await call(client,'memory_erase_preview',{})).isError).not.toBe(true)
    expect((await call(client,'memory_erase_preview',{mission_id:'mission-a'})).isError).not.toBe(true)
    expect((await call(client,'memory_erase_confirm',{mission_id:'mission-a',challenge:'x'.repeat(32)})).isError).not.toBe(true)
    expect((await call(client,'memory_erase_confirm',{challenge:'short'})).isError).toBe(true)
    expect(calls.map(entry=>entry.tool)).toEqual(['memory_erase_preview','memory_erase_preview','memory_erase_confirm'])
    expect(calls[0].arguments).toEqual({})
    expect(calls[1].arguments).toEqual({mission_id:'mission-a'})
  })

  it('forwards both billable redrive contracts without invoking a provider in the MCP schema test',async()=>{
    const calls:Array<{tool:string;arguments:Record<string,unknown>}> = []
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async input=>{calls.push(input);return {status:'mock-authorized'}}
    }})
    const base={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,plan_hash:'a'.repeat(64),
      expected_sequence:7,expected_call_set_digest:'b'.repeat(64),nodes:[{id:'task-a',prompt:'original task'}],reason:'retry after verified pre-effect result',
      evidence_kind:'provider_receipt',evidence_digest:'c'.repeat(64)}
    expect((await call(client,'mission_task_reconciliation_redrive',{...base,action_id:'redrive-a',resolves_terminal_action_id:'decision-a',expected_terminal_digest:'d'.repeat(64)})).isError).not.toBe(true)
    expect((await call(client,'mission_task_dlq_redrive',{...base,action_id:'dlq-a',expected_task_digest:'e'.repeat(64)})).isError).not.toBe(true)
    expect(calls.map(x=>x.tool)).toEqual(['mission_task_reconciliation_redrive','mission_task_dlq_redrive'])
  })

  it('propagates MCP cancellation through a read-only DZ23 runtime call',async()=>{
    let reached!:()=>void
    let signal!:AbortSignal
    const started=new Promise<void>(resolve=>{reached=resolve})
    const {client}=await connect({runtimeBridge:{
      listProjects:async()=>({projects:[]}),listCliInventory:async()=>({agents:[]}),listAcpProfiles:async()=>({profiles:[]}),
      listMissions:async()=>({missions:[]}),missionStatus:async()=>({}),startAcpMission:async()=>({}),pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
      providerInventory:async()=>({providers:[]}),listDesktopTargets:async()=>({targets:[]}),changeDesktopTarget:async()=>({}),providerCatalog:async()=>({providers:[]}),providerGatewayStatus:async()=>({}),
      beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),inspectAgentRuntimeTool:async(_input,control)=>{
        signal=control?.signal as AbortSignal
        reached()
        return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
      },
    }})
    const abort=new AbortController()
    const pending=client.callTool({name:'handoff_export',arguments:{project_id:'project-a',mission_id:'mission-a'}},undefined,{signal:abort.signal})
    await started
    abort.abort()
    await expect(pending).rejects.toThrow(/AbortError/)
    expect(signal.aborted).toBe(true)
  })

  it('lists models from the configured providers and says what is missing', async () => {
    const { client } = await connect()
    const { text } = await call(client, 'list_models')
    expect(text).toContain('anthropic:mock-claude')
    expect(text).toContain('openai:mock-gpt')
    expect(text).toContain('key from the plugin settings')
    expect(text).toMatch(/Not set up: .*gemini \(no API key\)/)
    expect(text).toMatch(/Not running on this computer: .*ollama/)
    expect(text).not.toContain('demo:demo-concise')

    const filtered = await call(client, 'list_models', { search: 'slow' })
    expect(filtered.text).toContain('openai:mock-gpt-slow')
    expect(filtered.text).not.toContain('anthropic:')
  })

  it('asks several models in parallel and returns every answer', async () => {
    const { client } = await connect()
    const { text, isError } = await call(client, 'ask_models', {
      prompt: 'Name a prime number.',
      models: ['anthropic:mock-claude', 'mock-gpt', 'openai:mock-gpt'],
    })
    expect(isError).toBe(false)
    expect(text).toContain('3 of 3 models finished')
    expect(text).toContain('<answer model="anthropic:mock-claude" name="Mock Claude"')
    expect(text).toContain('This is **mock-claude**, a mock model.')
    expect(text).toContain('This is **mock-gpt**, a mock model.')
    expect(text).toContain('> Name a prime number.')
    // A bare id with no obvious provider is reported, not guessed.
    expect(text).toContain('<answer model="mock-gpt" name="mock-gpt" status="error">')
    expect(text).toContain('Write it as provider:model')
  })

  it('reports provider errors per model and flags a call where every model failed', async () => {
    const { client } = await connect()
    const { text, isError } = await call(client, 'ask_models', { prompt: 'Hi', models: ['openai:mock-error'] })
    expect(isError).toBe(true)
    expect(text).toContain('status="error"')
    expect(text).toContain('The mock server was asked to fail.')

    const unset = await call(client, 'ask_models', { prompt: 'Hi', models: ['gemini:gemini-3-pro'] })
    expect(unset.isError).toBe(true)
    expect(unset.text).toContain('Google Gemini (gemini) no API key')
    expect(unset.text).toContain('configure_keys')
  })

  it('returns partial results when the wait runs out, and get_results collects the rest', async () => {
    // Hold the slow request until the fast answer has been collected.
    let releaseSlow!: () => void
    const slowGate = new Promise<void>(resolve => { releaseSlow = resolve })
    const gatedFetch: typeof fetch = async (url, init) => {
      if (typeof init?.body === 'string' && JSON.parse(init.body).model === 'mock-gpt-slow') await slowGate
      return fetch(url, init)
    }
    const { client } = await connect({ waitMs: 4000, fetch: gatedFetch })
    try {
      const first = await call(client, 'ask_models', { prompt: 'Slow please', models: ['openai:mock-gpt', 'openai:mock-gpt-slow'] })
      expect(first.text).toMatch(/[01] of 2 models finished/)
      const jobId = /job_id "([0-9a-f-]{36})"/i.exec(first.text)?.[1]
      expect(jobId).toBeTruthy()
      expect(first.text).toMatch(/Still answering:[^\n]*mock-gpt-slow/)
      let collected = first.text
      for (let i = 0; i < 10 && !collected.includes('This is **mock-gpt**'); i++) {
        collected += (await call(client, 'get_results', {job_id: jobId})).text
      }
      expect(collected).toContain('This is **mock-gpt**')
      const snapshot = await call(client, 'job_snapshot_v1', {job_id:jobId})
      expect(snapshot.isError).not.toBe(true)
      expect(JSON.parse(snapshot.text)).toMatchObject({schema:'job_snapshot_v1',job_id:jobId,kind:'ask',total_items:2})
      expect(snapshot.text).not.toContain('This is **mock-gpt**')
      expect((await call(client, 'job_snapshot_v1', {job_id:jobId})).text).toBe(snapshot.text)
      expect((await call(client, 'job_snapshot_v1', {job_id:jobId,limit:101})).isError).toBe(true)
      releaseSlow()

      let rest = await call(client, 'get_results', { job_id: jobId })
      for (let i = 0; i < 20 && rest.text.includes('Still answering'); i++) rest = await call(client, 'get_results', { job_id: jobId })
      expect(rest.text).toMatch(/2 of 2 models finished( \(1 returned earlier\))?/)
      expect(rest.text).toContain('This is **mock-gpt-slow**')
      expect(rest.text).not.toContain('This is **mock-gpt**,')

      // Without a job id, the latest job is used.
      expect((await call(client, 'get_results')).text).toContain('Nothing new')
      const implicitStop = await call(client, 'get_results', { stop: true })
      expect(implicitStop.isError).toBe(true)
      expect(implicitStop.text).toContain('explicit job_id')
      expect((await call(client, 'get_results', { job_id: 'nope' })).isError).toBe(true)
    } finally { releaseSlow() }
  }, 90_000)

  it('sends MCP progress notifications to the request progress token', async () => {
    const { client } = await connect({ waitMs: 4000 })
    const progress: Array<{ progressToken: string | number; progress: number; total?: number; message?: string }> = []
    client.setNotificationHandler(ProgressNotificationSchema, notification => {
      progress.push(notification.params)
    })
    await client.callTool({
      name: 'ask_models',
      arguments: { prompt: 'Progress reporting check', models: ['openai:mock-gpt', 'openai:mock-gpt-slow'] },
      _meta: { progressToken: 'parallax-progress-test' },
    })
    expect(progress.length).toBeGreaterThan(0)
    expect(progress.every(item => item.progressToken === 'parallax-progress-test')).toBe(true)
    expect(progress.every(item => item.progress >= 0 && (item.total === undefined || item.progress <= item.total))).toBe(true)
  })

  it('can stop a running job', async () => {
    const { client } = await connect({ waitMs: 200 })
    const first = await call(client, 'ask_models', { prompt: 'Take your time', models: ['openai:mock-gpt-slow'] })
    const jobId = /job_id "([0-9a-f-]{36})"/i.exec(first.text)?.[1]
    const stopped = await call(client, 'get_results', { job_id: jobId, stop: true })
    expect(stopped.text).toContain('status="stopped"')
  })

  it('runs a group discussion where each model sees the others', async () => {
    // Four turns of real timers: give the inline wait room on a loaded machine,
    // otherwise the tool returns a job handle instead of the transcript.
    const { client } = await connect({ waitMs: 60_000 })
    const { text, isError } = await call(client, 'group_discussion', {
      topic: 'Tabs or spaces?',
      participants: [{ model: 'anthropic:mock-claude' }, { model: 'openai:mock-gpt', name: 'Skeptic', persona: 'Disagree politely.' }],
      rounds: 2,
    })
    expect(isError).toBe(false)
    expect(text).toContain('4 of 4 turns, finished')
    expect(text.match(/<turn /g)).toHaveLength(4)
    expect(text).toContain('<turn round="1" model="anthropic:mock-claude" name="Mock Claude"')
    expect(text).toContain('<turn round="2" model="openai:mock-gpt" name="Skeptic"')
    // Each participant is told who it is, and hears the previous speaker by name.
    expect(text).toContain('Speaking as **Mock Claude**')
    expect(text).toContain('Speaking as **Skeptic**')
    expect(text).toContain('[Mock Claude]: Speaking as **Mock Claude**')
  }, 90_000) // Allow the 60s inline wait plus setup and transport overhead.

  it('says when nothing is reachable, and points Claude Code at subagents for Claude models', async () => {
    const env = { PARALLAX_OLLAMA_BASE_URL: CLOSED, PARALLAX_LMSTUDIO_BASE_URL: CLOSED }
    const inClaudeCode = await connect({ env, clientName: 'claude-code' })
    const listed = await call(inClaudeCode.client, 'list_models')
    expect(listed.text).toContain('No provider can be reached yet')
    expect(listed.text).toContain('parallax:panelist')

    const asked = await call(inClaudeCode.client, 'ask_models', { prompt: 'Hi', models: ['anthropic:claude-opus-5-5'] })
    expect(asked.isError).toBe(true)
    expect(asked.text).toContain('parallax:panelist')
    expect(asked.text).toContain('No provider has an API key yet')
    expect(asked.text).toContain('Without a key, if they\'re running: ollama, lmstudio')

    // Other hosts have no Claude subagents to offer.
    const elsewhere = await connect({ env, clientName: 'codex-mcp-client' })
    expect((await call(elsewhere.client, 'list_models')).text).not.toContain('panelist')
  })

  it('refuses a discussion with a participant it cannot reach', async () => {
    const { client } = await connect()
    const { text, isError } = await call(client, 'group_discussion', {
      topic: 'Hi',
      participants: [{ model: 'anthropic:mock-claude' }, { model: 'xai:grok-9' }],
    })
    expect(isError).toBe(true)
    expect(text).toContain('xAI (xai) no API key')
  })

  it('uses keys from the key page, standard variables, and ignores unexpanded placeholders', async () => {
    const dataDir = await mkdtemp(join(dir, 'data-'))
    const keys = new KeyStore(join(dataDir, 'api-keys.json'), plainSeal.seal, plainSeal.unseal)
    await keys.set('anthropic', TEST_KEY, mock.origin)
    // Saved for the real OpenAI API, so it must not be sent to the mock server.
    await keys.set('openai', TEST_KEY, 'https://api.openai.com/v1')
    const env = {
      ...baseEnv(),
      PARALLAX_ANTHROPIC_API_KEY: '${user_config.anthropic_api_key}',
      PARALLAX_OPENAI_API_KEY: '',
      PARALLAX_GEMINI_API_KEY: '${user_config.gemini_api_key}',
      OPENROUTER_API_KEY: TEST_KEY,
      PARALLAX_OPENROUTER_BASE_URL: `${mock.origin}/v1`,
    }
    const { client } = await connect({ env, dataDir })
    const { text } = await call(client, 'list_models')
    expect(text).toMatch(/Anthropic \[anthropic\]: ready, key from the Parallax key page/)
    expect(text).toContain(`openai (the saved key is for https://api.openai.com, not ${mock.origin})`)
    expect(text).toMatch(/OpenRouter \[openrouter\]: ready, key from the OPENROUTER_API_KEY environment variable/)
    expect(text).toMatch(/gemini \(no API key\)/)

    const answer = await call(client, 'ask_models', { prompt: 'Hi', models: ['anthropic:mock-claude', 'openrouter:mock-gpt'] })
    expect(answer.text).toContain('This is **mock-claude**')
    expect(answer.text).toContain('This is **mock-gpt**')
  })

  it('serves a key page that saves keys without ever sending them back', async () => {
    let opened = ''
    const env = { ...baseEnv(), PARALLAX_OPENAI_API_KEY: undefined }
    const { client, dataDir } = await connect({ env, openUrl: async (url) => void (opened = url) })
    const result = await call(client, 'configure_keys', { provider: 'openai' })
    expect(result.text).toContain('Opened the Parallax key page')
    const url = new URL(opened)
    expect(url.hostname).toBe('127.0.0.1')
    expect(url.hash).toBe('#provider=openai')
    const token = url.searchParams.get('token')!
    const base = url.origin

    const page = await fetch(base)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")

    const api = (route: string, body?: unknown, headers: Record<string, string> = {}) =>
      fetch(`${base}/api/${route}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'x-parallax-token': token, 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })

    expect((await api('state', undefined, { 'x-parallax-token': 'wrong' })).status).toBe(403)
    expect((await api('state', undefined, { origin: 'https://evil.example' })).status).toBe(403)
    const rebind = await new Promise<number>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port: Number(url.port), path: '/api/state', headers: { host: 'evil.example', 'x-parallax-token': token } }, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    expect(rebind).toBe(403)

    const before = await (await api('state')).json()
    expect(before.providers.find((p: { id: string }) => p.id === 'openai')).toMatchObject({ ready: false, saved: false })

    const saved = await api('save', { providerId: 'openai', key: TEST_KEY })
    expect(saved.status).toBe(200)
    const savedBody = await saved.text()
    expect(savedBody).not.toContain(TEST_KEY)
    expect(JSON.parse(savedBody).test).toEqual({ ok: true, count: 3 })

    const file = JSON.parse(await readFile(join(dataDir, 'api-keys.json'), 'utf8'))
    expect(file.openai.origin).toBe(mock.origin)
    expect((await call(client, 'list_models', { provider: 'openai' })).text).toContain('key from the Parallax key page')

    const custom = await api('save', { providerId: 'custom-openai', key: '', baseUrl: 'ftp://example.com' })
    expect(custom.status).toBe(400)
    expect((await api('save', { providerId: 'chatgpt', key: 'x' })).status).toBe(400)

    await api('remove', { providerId: 'openai' })
    expect(JSON.parse(await readFile(join(dataDir, 'api-keys.json'), 'utf8')).openai).toBeUndefined()
  })
})
