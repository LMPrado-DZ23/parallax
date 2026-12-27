import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startDz23McpRuntimeBridge } from './dz23-mcp-runtime-bridge'

const active: Array<{close():Promise<void>;descriptorPath:string;root:string}> = []
const projectId = `parallax-${'a'.repeat(32)}`

describe('local review synthesis route', () => {
  it('requires authentication and validates opinions before calling the sidecar', async () => {
    const calls:unknown[]=[]
    const {descriptor}=await fixture({synthesizeReviews:async input=>{
      calls.push(input)
      return {ok:true,result:{decision:'divergent',auto_merge:false}}
    }})
    const url=descriptor.url+'/v1/reviews/synthesize'
    const opinions=[{reviewer:'executor',verdict:'approve'},{reviewer:'auditor',verdict:'reject'}]
    expect((await http(url,undefined,{opinions})).status).toBe(401)
    expect((await http(url,descriptor.token,{opinions:[{reviewer:'a',verdict:'unknown'}]})).status).toBe(400)
    expect(calls).toHaveLength(0)
    expect(await http(url,descriptor.token,{opinions})).toMatchObject({status:200,body:{ok:true,result:{decision:'divergent',auto_merge:false}}})
    expect(calls).toEqual([{opinions}])
  })
})

describe('stored result read route',()=>{
  it('validates deletion receipts and never returns content',async()=>{
    const requestId='8ac2a930-9b4a-4e74-994b-300f376982eb'
    const resultId='a'.repeat(16)
    const {descriptor}=await fixture({deleteStoredResult:async input=>({...input,status:'deleted',content:'private'})})
    const url=descriptor.url+'/v1/providers/results-delete'
    expect((await http(url,undefined,{request_id:requestId,result_id:resultId})).status).toBe(401)
    expect((await http(url,descriptor.token,{request_id:requestId,result_id:'../other'})).status).toBe(400)
    expect((await http(url,descriptor.token,{request_id:requestId,result_id:resultId})).body)
      .toEqual({request_id:requestId,result_id:resultId,status:'deleted'})
  })
  it('lists only approved metadata and rejects extra input',async()=>{
    const requestId='8ac2a930-9b4a-4e74-994b-300f376982eb'
    const {descriptor}=await fixture({listStoredResults:async input=>({...input,status:'listed',enabled:true,
      items:[{id:'a'.repeat(16),job_id:'job',agent:'agent',bytes:5,created_at:123,content:'private'}]})})
    const url=descriptor.url+'/v1/providers/results-list'
    expect((await http(url,descriptor.token,{request_id:requestId,extra:true})).status).toBe(400)
    const response=await http(url,descriptor.token,{request_id:requestId})
    expect(response.body).toEqual({request_id:requestId,status:'listed',enabled:true,truncated:false,
      items:[{id:'a'.repeat(16),job_id:'job',agent:'agent',bytes:5,created_at:123}]})
  })
  it('rejects invalid requests and returns only the requested result after confirmation',async()=>{
    const calls:unknown[]=[]
    const requestId='8ac2a930-9b4a-4e74-994b-300f376982eb'
    const resultId='a'.repeat(16)
    const {descriptor}=await fixture({readStoredResult:async input=>{
      calls.push(input)
      return {...input,status:'read',content:'local result'}
    }})
    const url=descriptor.url+'/v1/providers/results-read'
    expect((await http(url,undefined,{request_id:requestId,result_id:resultId})).status).toBe(401)
    expect((await http(url,descriptor.token,{request_id:requestId,result_id:'../other'})).status).toBe(400)
    expect(calls).toHaveLength(0)
    expect(await http(url,descriptor.token,{request_id:requestId,result_id:resultId})).toMatchObject({status:200,
      body:{request_id:requestId,result_id:resultId,status:'read',content:'local result'}})
    expect(calls).toEqual([{request_id:requestId,result_id:resultId}])
  })
  it('does not disclose content on cancellation or mismatched receipts',async()=>{
    const requestId='8ac2a930-9b4a-4e74-994b-300f376982eb'
    const resultId='b'.repeat(16)
    const {descriptor}=await fixture({readStoredResult:async input=>({...input,status:'cancelled',content:'private'})})
    expect((await http(descriptor.url+'/v1/providers/results-read',descriptor.token,{request_id:requestId,result_id:resultId})).body)
      .toEqual({request_id:requestId,status:'cancelled'})
  })
})

function http(url: string, token?: string, body?: unknown) {
  return new Promise<{status:number;body:Record<string,unknown>}>((resolve,reject)=>{
    const target=new URL(url)
    const req=request({host:target.hostname,port:Number(target.port),path:target.pathname,method:body===undefined?'GET':'POST',
      headers:{...(token?{authorization:`Bearer ${token}`}:{ }),...(body===undefined?{}:{'content-type':'application/json'})}},res=>{
      const chunks:Buffer[]=[];res.on('data',part=>chunks.push(Buffer.from(part)));res.on('end',()=>{
        try{resolve({status:res.statusCode??0,body:JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string,unknown>})}catch(error){reject(error)}
      })
    });req.on('error',reject);if(body!==undefined)req.end(JSON.stringify(body));else req.end()
  })
}

async function fixture(overrides: Partial<Parameters<typeof startDz23McpRuntimeBridge>[0]> = {}) {
  const root=await mkdtemp(join(tmpdir(),'parallax-mcp-runtime-'))
  const bridge=await startDz23McpRuntimeBridge({dataDir:root,
    listProjects:async()=>[{project_id:projectId,name:'Source Project',available:true,canonical_path:'C:\\private\\source'}],
    listCliInventory:async()=>[{id:'gemini-cli',desktop_id:'gemini',version:'3.2.1',version_state:'reported',aliases:['gemini'],label:'Gemini CLI',category:'official',installed:true,text_response_adapter:false,agent_task_adapter:false,matches:[{alias:'gemini',executable:'gemini.cmd'}],capability:'discovery_only',authentication_state:'not_checked',task_adapter_state:'unavailable',verification_state:'not_run',next_check:'task_adapter_and_policy_verification_required',status:'cli_detected_task_execution_unavailable'}],
    listAcpProfiles:async()=>[{id:`parallax-acp-${'b'.repeat(32)}`,version:'1.0',image:'private/image',executable:'C:\\private\\cli.exe'}],
    providerInventory:async()=>({ok:true,providers:[{name:'OpenAI',base_url:'https://private.example/v1',auth_type:'oauth',protocol:'responses',auth:{kind:'oauth',connected:true,account_id:'private-account',access_token:'secret'},models:[{id:'gpt-test',label:'GPT Test'}]}],models:[{value:'OpenAI/gpt-test',label:'GPT Test · OpenAI'}],active_model:'OpenAI/gpt-test',model_count:1}),
    listDesktopTargets:async()=>({ok:true,targets:[{id:'claude_code',name:'Claude Code',desc:'Terminal e IDEs',icon:'🤖',protocol:'anthropic',installed:true,connected:false,gateway_running:false,port:4567,local_path:'C:\\private\\profile'},{id:'claude_desktop',name:'Claude Desktop',desc:'App para computador',protocol:'anthropic',installed:false,profile_found:true,connected:true,gateway_running:true,port:4568},{id:'codex',name:'Codex Desktop',desc:'App para computador',protocol:'openai',installed:true,profile_found:false,connected:true,gateway_running:false,port:4569}]}),
    providerCatalog:async()=>({ok:true,catalog:[{id:'codex',label:'Codex / ChatGPT',kind:'oauth',protocol:'responses',source:'codex',description:'private description',base_url:'https://secret.example',env_key:'PRIVATE_KEY',models:'gpt-test|GPT Test'}]}),
    providerGatewayStatus:async()=>({ok:true,running:true,requests:5,errors:1,avg_ms:12.5,uptime_s:99,port:4321,by_provider:{Private:5},by_model:{secret:5},events:[{path:'/v1/chat/completions',model:'secret',prompt:'private'}]}),
    changeDesktopTarget:async input=>({status:input.action==='connect'?'connected':'disconnected',...input,port:4567}),
    beginProviderOAuth:async input=>({status:'started',...input,source:'codex',url:'https://auth.example/private',state:'private-oauth-state'}),
    cancelProviderOAuth:async input=>({status:'cancelled',...input,state:'private-oauth-state'}),
    listMissions:async input=>({missions:[{project_id:input.project_id,mission_id:'mission-1',status:'paused',goal:'Goal',next_action:'Review'}],total:1}),
    missionStatus:async input=>({project_id:input.project_id,mission_id:input.mission_id,status:'awaiting_acceptance',goal:'Goal ghp_123456789012345678901234567890',next_action:'Review',
      job_receipts:[],job_receipts_truncated:false,proposal_digest:'b'.repeat(64),staged_proposals:[{task_id:'execute',title:'Edit',changes:[
        {path:'src/a.ts',baseSha256:'c'.repeat(64),stagedSha256:'d'.repeat(64),content:'PRIVATE SOURCE CODE',baseContent:'PRIVATE BASE'}]}],
      counts:{acceptance_criteria:1,completed_tasks:1,active_tasks:0,blocked_tasks:0},usage:{calls:1},active_reservations:{count:0},provider_quota:'not_reported'}),
    startAcpMission:async input=>({status:'started',project_id:(input as any).project_id,mission_id:'mission-started',job_id:'job-started',job_status:'queued'}),
    pauseMission:async input=>({status:'running',project_id:input.project_id,mission_id:input.mission_id,job_id:`job-${'1'.repeat(36)}`,pause_requested:true}),
    resumeMission:async input=>({status:'resumed',project_id:input.project_id,mission_id:input.mission_id,job_id:`job-${'2'.repeat(36)}`,job_status:'queued'}),
    cancelMission:async()=>({status:'cancelled'}),
    inspectWorkspace:async input=>input.tool==='workspace_read'
      ? {workspace:'C:\\private\\source',path:String(input.arguments.path??'.'),content:'masked value'}
      : input.tool==='workspace_search'
        ? {workspace:'C:\\private\\source',query:input.arguments.query,results:[{path:'src/a.ts',line:4,text:'masked value'}],files_scanned:2}
        : {operation:String(input.arguments.operation??'status'),output:' M src/a.ts'},
    ...overrides})
  active.push({...bridge,root})
  const descriptor=JSON.parse(await readFile(bridge.descriptorPath,'utf8')) as {url:string;token:string}
  return {bridge,root,descriptor}
}

afterEach(async()=>{for(const item of active.splice(0)){await item.close();await rm(item.root,{recursive:true,force:true})}})

describe('Parallax desktop runtime MCP bridge',()=>{
  it('projects local routing models without URLs or credentials',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({inspectAgentRuntimeTool:async input=>{
      calls.push(input)
      return [{provider:'local',model:'test',tier:'local',enabled:true,location:'local',
        inference_verified:false,base_url:'http://private.example',credential_source:'secret'}]
    }})
    const url=`${descriptor.url}/v1/runtime/inspect`
    const input={tool:'list_models',arguments:{}}
    expect((await http(url,descriptor.token,{...input,arguments:{refresh:true}})).status).toBe(400)
    const response=await http(url,descriptor.token,input)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({value:[{provider:'local',model:'test',tier:'local',enabled:true,location:'local',inference_verified:false}]})
    expect(calls).toEqual([input])
  })
  it('serves authenticated health checks over HTTP and exposes only public receipts',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({healthCheck:async(input,control)=>{
      calls.push(input)
      expect(control.signal.aborted).toBe(false)
      return {status:'completed',secret:'private-batch',results:[
        {target:'openai:gpt-test',status:'verified',result:{provider:'openai',model:'gpt-test',verified_at:'2026-12-22T18:00:00.000Z',
          latency_ms:12,estimated_cost_usd:0.0001,expected_reply:true,secret:'private-provider'}},
        {target:'other:model',status:'failed',error:'private-error'},
      ]}
    }})
    const input={confirm_billable:true,estimated_budget_usd:0.01,targets:[{
      request_id:'123e4567-e89b-42d3-a456-426614174000',target:'openai:gpt-test',confirm_billable:true,
      base_url:'https://api.openai.com/v1',auth_source:'key',input_price_per_million_usd:1,output_price_per_million_usd:2,
    }]}
    const url=`${descriptor.url}/v1/providers/health-check`
    expect((await http(url,undefined,input)).status).toBe(401)
    expect((await http(url,'wrong-token',input)).status).toBe(401)
    expect(calls).toHaveLength(0)
    const response=await http(url,descriptor.token,input)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({status:'completed',results:[
      {target:'openai:gpt-test',status:'verified',result:{provider:'openai',model:'gpt-test',verified_at:'2026-12-22T18:00:00.000Z',
        latency_ms:12,estimated_cost_usd:0.0001,expected_reply:true}},
      {target:'other:model',status:'failed'},
    ]})
    expect(calls).toEqual([input])
  })

  it('preserves an uncertain desktop write outcome without reporting a transport failure',async()=>{
    const {descriptor}=await fixture({changeDesktopTarget:async input=>({status:'unconfirmed',...input})})
    const input={request_id:'8ac2a930-9b4a-4e74-994b-300f376982ed',target_id:'codex',action:'connect'}
    const response=await http(`${descriptor.url}/v1/providers/desktop-target-action`,descriptor.token,input)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({status:'unconfirmed',...input})
  })
  it('forwards one bounded model verification and exposes only its validated receipt',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({verifyModel:async input=>{calls.push(input);return {status:'verified',inference_verified:true,provider:'openai',model:'gpt-test',
      verified_at:'2026-12-22T18:00:00.000Z',latency_ms:12,estimated_cost_usd:0.0001,expected_reply:true,secret:'must-not-leak'}}})
    const input={request_id:'123e4567-e89b-42d3-a456-426614174000',target:'openai:gpt-test',confirm_billable:true,base_url:'https://api.openai.com/v1',
      auth_source:'oauth',input_price_per_million_usd:1,output_price_per_million_usd:2,timeout_ms:10000,max_output_tokens:32}
    const result=await http(`${descriptor.url}/v1/providers/verify-model`,descriptor.token,input)
    expect(result.status).toBe(200)
    expect(result.body).toEqual({status:'verified',inference_verified:true,provider:'openai',model:'gpt-test',verified_at:'2026-12-22T18:00:00.000Z',
      latency_ms:12,estimated_cost_usd:0.0001,expected_reply:true})
    expect(JSON.stringify(result.body)).not.toContain('must-not-leak')
    expect(calls).toEqual([input])
    expect((await http(`${descriptor.url}/v1/providers/verify-model`,descriptor.token,{...input,extra:true})).status).toBe(400)
    expect(calls).toHaveLength(1)
  })

  it('accepts a bounded large patch only for the owner approval route',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({inspectAgentRuntimeTool:async input=>{calls.push(input);return {status:'approved'}}})
    const patch='x'.repeat(80_000)
    const request={tool:'patch_validate_approve',arguments:{patch,command:'npm test',timeout_ms:30000}}
    const approved=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,request)
    expect(approved.status).toBe(200)
    expect(approved.body).toEqual({value:{status:'approved'}})
    expect(calls).toEqual([request])
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'patch_validate_approve',arguments:{patch,command:'npm test\nmalicious'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'patch_validate_approve',arguments:{patch,command:'npm test',extra:true}})).status).toBe(400)
    expect(calls).toHaveLength(1)
  })

  it('validates patch execution and job lifecycle tool arguments at the bridge boundary',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({inspectAgentRuntimeTool:async input=>{calls.push(input);return {status:'running',job_id:'job-12345678-1234-4234-8234-123456789abc'}}})
    const patch='diff --git a/src/a.ts b/src/a.ts\n'
    const started=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'patch_validate',arguments:{patch,command:'npm test',approval_token:'x'.repeat(32)}})
    expect(started.status).toBe(200)
    expect(calls).toEqual([{tool:'patch_validate',arguments:{patch,command:'npm test',approval_token:'x'.repeat(32)}}])
    const statusInput={tool:'patch_validate_status',arguments:{project_id:projectId,job_id:'job-12345678-1234-4234-8234-123456789abc'}}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,statusInput)).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{...statusInput,arguments:{...statusInput.arguments,job_id:'../bad'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'patch_validate',arguments:{patch,command:'npm test',approval_token:'short'}})).status).toBe(400)
    expect(calls).toHaveLength(2)
  })

  it('preserves bounded project metadata and rejects unrecognized initialization fields',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({initializeProject:async input=>{calls.push(input);return {project_id:input.project_id,status:'initialized'}}})
    const initialized=await http(`${descriptor.url}/v1/projects/initialize`,descriptor.token,{project_id:projectId})
    expect(initialized.status).toBe(200)
    expect(initialized.body).toEqual({project_id:projectId,status:'initialized'})
    expect(calls).toEqual([{project_id:projectId}])
    const metadata=await http(`${descriptor.url}/v1/projects/initialize`,descriptor.token,{project_id:projectId,workspace:'C:\\private\\source',repository:'https://example.invalid/repo',branch:'feature/a'})
    expect(metadata.status).toBe(200)
    expect(calls).toEqual([{project_id:projectId},{project_id:projectId,workspace:'C:\\private\\source',repository:'https://example.invalid/repo',branch:'feature/a'}])
    expect((await http(`${descriptor.url}/v1/projects/initialize`,descriptor.token,{project_id:projectId,untrusted:true})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/projects/initialize`,descriptor.token,{project_id:'project-other'})).status).toBe(400)
    expect(calls).toHaveLength(2)
  })
  it('requires the local bearer capability and serves only registered project summaries',async()=>{
    const {descriptor}=await fixture({listAcpProfiles:async()=>[
      {id:`parallax-acp-${'b'.repeat(32)}`,version:'1.0',cliAdapter:{catalogId:'claude-code',version:'2.1.4'}}
    ]})
    expect((await http(`${descriptor.url}/v1/projects`)).status).toBe(401)
    const result=await http(`${descriptor.url}/v1/projects`,descriptor.token)
    expect(result.status).toBe(200)
    expect(result.body.projects).toEqual([{project_id:projectId,name:'Source Project',available:true}])
    expect(JSON.stringify(result.body)).not.toContain('private')
    const inventory=await http(`${descriptor.url}/v1/agents/cli-inventory`,descriptor.token)
    expect((inventory.body.agents as Array<Record<string,unknown>>)[0]).toMatchObject({id:'gemini-cli',desktop_id:'gemini',version:'3.2.1',version_state:'reported',installed:true,agent_task_adapter:false,capability:'discovery_only',authentication_state:'not_checked',task_adapter_state:'unavailable',verification_state:'not_run',next_check:'task_adapter_and_policy_verification_required'})
    expect(JSON.stringify(inventory.body)).not.toContain('C:\\')
    const profiles=await http(`${descriptor.url}/v1/acp/profiles`,descriptor.token)
    expect(profiles.body.profiles).toEqual([{id:`parallax-acp-${'b'.repeat(32)}`,version:'1.0'}])
    expect(JSON.stringify(profiles.body)).not.toContain('private')
    expect(JSON.stringify(profiles.body)).not.toContain('claude-code')
    const providers=await http(`${descriptor.url}/v1/providers/inventory`,descriptor.token)
    expect(providers.body).toMatchObject({providers:[{name:'OpenAI',auth_type:'oauth',protocol:'responses',auth_status:{connected:true},models:[{id:'gpt-test'}]}],active_model:'OpenAI/gpt-test',model_count:1})
    expect(JSON.stringify(providers.body)).not.toContain('secret')
    expect(JSON.stringify(providers.body)).not.toContain('private')
    const targets=await http(`${descriptor.url}/v1/providers/desktop-targets`,descriptor.token)
    expect(targets.body.targets).toEqual([
      {id:'claude_code',name:'Claude Code',description:'Terminal e IDEs',protocol:'anthropic',installed:true,connected:false,gateway_running:false},
      {id:'claude_desktop',name:'Claude Desktop',description:'App para computador',protocol:'anthropic',installed:false,connected:true,gateway_running:true,profile_found:true},
      {id:'codex',name:'Codex Desktop',description:'App para computador',protocol:'openai',installed:true,connected:true,gateway_running:false,profile_found:false},
    ])
    expect(JSON.stringify(targets.body)).not.toContain('private')
    expect(JSON.stringify(targets.body)).not.toContain('4567')
    const catalog=await http(`${descriptor.url}/v1/providers/catalog`,descriptor.token)
    expect(catalog.body).toEqual({providers:[{id:'codex',label:'Codex / ChatGPT',auth_mode:'oauth',protocol:'responses',models:[{id:'gpt-test',label:'GPT Test'}]}]})
    expect(JSON.stringify(catalog.body)).not.toContain('secret')
    expect(JSON.stringify(catalog.body)).not.toContain('PRIVATE_KEY')
    const gateway=await http(`${descriptor.url}/v1/providers/gateway-status`,descriptor.token)
    expect(gateway.body).toEqual({running:true,requests:5,errors:1,average_latency_ms:12.5,uptime_seconds:99})
    expect(JSON.stringify(gateway.body)).not.toContain('secret')
    expect(JSON.stringify(gateway.body)).not.toContain('4321')
    const targetAction=await http(`${descriptor.url}/v1/providers/desktop-target-action`,descriptor.token,{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ed',target_id:'codex',action:'connect'})
    expect(targetAction.body).toEqual({status:'connected',request_id:'8ac2a930-9b4a-4e74-994b-300f376982ed',target_id:'codex',action:'connect'})
    const invalidAction=await http(`${descriptor.url}/v1/providers/desktop-target-action`,descriptor.token,{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ee',target_id:'../../outside',action:'connect'})
    expect(invalidAction.status).toBe(400)
    const oauth=await http(`${descriptor.url}/v1/providers/oauth/begin`,descriptor.token,{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',provider_name:'OpenAI'})
    expect(oauth.body).toEqual({status:'started',provider_name:'OpenAI',request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',source:'codex'})
    expect(JSON.stringify(oauth.body)).not.toContain('private')
    const canceled=await http(`${descriptor.url}/v1/providers/oauth/cancel`,descriptor.token,{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',provider_name:'OpenAI'})
    expect(canceled.body).toEqual({status:'cancelled',provider_name:'OpenAI',request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb'})
  })

  it('rejects task-execution claims and absolute paths in CLI inventory',async()=>{
    const {descriptor}=await fixture({listCliInventory:async()=>[{id:'unverified',aliases:['unverified'],label:'Unverified CLI',category:'official',installed:true,
      text_response_adapter:false,agent_task_adapter:true,matches:[{alias:'unverified',executable:'C:\\private\\cli.exe'}],capability:'discovery_only',status:'not verified'}]})
    const response=await http(`${descriptor.url}/v1/agents/cli-inventory`,descriptor.token)
    expect(response.status).toBe(400)
    expect(response.body).toEqual({error:'request_failed'})
  })

  it('rejects incomplete or duplicate desktop destinations instead of presenting partial state',async()=>{
    const target={id:'codex',name:'Codex Desktop',desc:'App para computador',protocol:'openai',installed:true,connected:false,gateway_running:false}
    const {descriptor}=await fixture({listDesktopTargets:async()=>({ok:true,targets:[target,target,target]})})
    const response=await http(`${descriptor.url}/v1/providers/desktop-targets`,descriptor.token)
    expect(response.status).toBe(400)
    expect(response.body).toEqual({error:'request_failed'})
  })

  it('bounds project mission requests and removes staged source contents from MCP status',async()=>{
    const {descriptor}=await fixture()
    const invalid=await http(`${descriptor.url}/v1/missions/list`,descriptor.token,{project_id:'other',limit:50})
    expect(invalid.status).toBe(400)
    const listed=await http(`${descriptor.url}/v1/missions/list`,descriptor.token,{project_id:projectId,limit:50})
    expect(listed.body.total).toBe(1)
    expect(JSON.stringify(listed.body)).not.toContain('ghp_123456789012345678901234567890')
    const status=await http(`${descriptor.url}/v1/missions/status`,descriptor.token,{project_id:projectId,mission_id:'mission-1'})
    expect(status.status).toBe(200)
    expect(JSON.stringify(status.body)).not.toContain('PRIVATE SOURCE CODE')
    expect(JSON.stringify(status.body)).not.toContain('PRIVATE BASE')
    expect(JSON.stringify(status.body)).not.toContain('ghp_123456789012345678901234567890')
    expect(status.body.staged_proposals).toEqual([{task_id:'execute',title:'Edit',changes:[{
      path:'src/a.ts',baseSha256:'c'.repeat(64),stagedSha256:'d'.repeat(64)}]}])
  })

  it('does not remove a descriptor replaced by another runtime owner',async()=>{
    const {bridge,descriptor}=await fixture()
    const other=JSON.stringify({version:1,url:'http://127.0.0.1:12345',token:'e'.repeat(64)})
    await writeFile(bridge.descriptorPath,other)
    await bridge.close()
    active.splice(active.findIndex(item=>item.descriptorPath===bridge.descriptorPath),1)
    expect(await readFile(bridge.descriptorPath,'utf8')).toBe(other)
    expect(descriptor.token).toHaveLength(64)
  })

  it('dispatches a bounded ACP mission request to the desktop consent flow',async()=>{
    const {descriptor}=await fixture()
    const valid={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',project_id:projectId,goal:'Implement and review the requested change',executor_profile_id:`parallax-acp-${'b'.repeat(32)}`,reviewer_profile_id:`parallax-acp-${'c'.repeat(32)}`}
    const rejected=await http(`${descriptor.url}/v1/missions/start-acp`,descriptor.token,{...valid,untrusted:'extra'})
    expect(rejected.status).toBe(400)
    const accepted=await http(`${descriptor.url}/v1/missions/start-acp`,descriptor.token,valid)
    expect(accepted.status).toBe(200)
    expect(accepted.body).toEqual({status:'started',project_id:projectId,mission_id:'mission-started',job_id:'job-started',job_status:'queued'})
  })

  it('dispatches an idempotency-keyed provider mission request through the desktop consent callback',async()=>{
    const calls: unknown[]=[]
    const {descriptor}=await fixture({startProviderMission:async input=>{
      calls.push(input)
      return {status:'started',project_id:projectId,mission_id:'mcp-abc123',job_id:'job-provider',job_status:'queued'}
    }})
    const valid={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',request:{project_id:projectId,goal:'Run a provider-backed task'}}
    expect((await http(`${descriptor.url}/v1/missions/start-provider`,descriptor.token,{...valid,extra:true})).status).toBe(400)
    const accepted=await http(`${descriptor.url}/v1/missions/start-provider`,descriptor.token,valid)
    expect(accepted.status).toBe(200)
    expect(accepted.body).toEqual({status:'started',project_id:projectId,mission_id:'mcp-abc123',job_id:'job-provider',job_status:'queued'})
    expect(calls).toEqual([{request_id:valid.request_id,request:valid.request}])
  })

  it('dispatches lifecycle requests only for syntactically scoped mission IDs',async()=>{
    const {descriptor}=await fixture()
    const input={project_id:projectId,mission_id:'mission-1'}
    const paused=await http(`${descriptor.url}/v1/missions/pause`,descriptor.token,input)
    expect(paused.status).toBe(200)
    expect(paused.body).toMatchObject({status:'running',project_id:projectId,mission_id:'mission-1',pause_requested:true})
    const resumed=await http(`${descriptor.url}/v1/missions/resume`,descriptor.token,input)
    expect(resumed.status).toBe(200)
    expect(resumed.body).toMatchObject({status:'resumed',job_status:'queued'})
    const cancelled=await http(`${descriptor.url}/v1/missions/cancel`,descriptor.token,input)
    expect(cancelled.status).toBe(200)
    expect(cancelled.body).toMatchObject({status:'cancelled',project_id:projectId,mission_id:'mission-1'})
    const invalid=await http(`${descriptor.url}/v1/missions/cancel`,descriptor.token,{...input,extra:true})
    expect(invalid.status).toBe(400)
  })

  it('aborts the desktop operation when the authenticated MCP client disconnects',async()=>{
    let reached!:()=>void
    let finished!:()=>void
    let signal!:AbortSignal
    const invoked=new Promise<void>(resolve=>{reached=resolve})
    const settled=new Promise<void>(resolve=>{finished=resolve})
    const {descriptor}=await fixture({cancelMission:async(_input,control)=>{
      signal=control.signal
      reached()
      await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}))
      finished()
      return {status:'cancelled'}
    }})
    const target=new URL(`${descriptor.url}/v1/missions/cancel`)
    const req=request({host:target.hostname,port:Number(target.port),path:target.pathname,method:'POST',
      headers:{authorization:`Bearer ${descriptor.token}`,'content-type':'application/json'}},()=>undefined)
    req.on('error',()=>undefined)
    req.end(JSON.stringify({project_id:projectId,mission_id:'mission-1'}))
    await invoked
    const aborted=new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}))
    req.destroy()
    await aborted
    await settled
    expect(signal.aborted).toBe(true)
  })

  it('exposes only bounded workspace read operations and strips the local root path',async()=>{
    const {descriptor}=await fixture()
    const project={project_id:projectId,tool:'workspace_read',arguments:{path:'src/a.ts'}}
    const read=await http(`${descriptor.url}/v1/workspace/inspect`,descriptor.token,project)
    expect(read.status).toBe(200)
    expect(read.body).toMatchObject({project_id:projectId,path:'src/a.ts',content:'masked value'})
    expect(JSON.stringify(read.body)).not.toContain('C:\\private')
    const search=await http(`${descriptor.url}/v1/workspace/inspect`,descriptor.token,{project_id:projectId,tool:'workspace_search',arguments:{query:'masked'}})
    expect(search.body).toMatchObject({results:[{path:'src/a.ts',line:4,text:'masked value'}],files_scanned:2})
    const git=await http(`${descriptor.url}/v1/workspace/inspect`,descriptor.token,{project_id:projectId,tool:'git_readonly',arguments:{operation:'status'}})
    expect(git.body).toMatchObject({project_id:projectId,operation:'status',output:' M src/a.ts'})
    const traversal=await http(`${descriptor.url}/v1/workspace/inspect`,descriptor.token,{...project,arguments:{path:'../outside'}})
    expect(traversal.status).toBe(400)
    const extra=await http(`${descriptor.url}/v1/workspace/inspect`,descriptor.token,{...project,arguments:{path:'src/a.ts',workspace:'C:\\private\\source'}})
    expect(extra.status).toBe(400)
  })

  it('dispatches fixed runtime inspections and owner-mediated job control',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({inspectAgentRuntimeTool:async(input)=>{calls.push(input);return input.tool==='mission_resume'&&input.arguments.job_id==='job-app-paused'
      ? {job_id:`job-${'5'.repeat(36)}`,project_id:'project-a',mission_id:'mission-app',status:'resumed',job_status:'queued'} : input.tool==='mission_resume'
        ? {job_id:`job-${'3'.repeat(36)}`,project_id:'project-a',mission_id:'mission-a',status:'queued',max_iterations:3,lease_token:'new-fixture-lease-token'} : input.tool==='mission_cancel'
      ? {job_id:input.arguments.job_id,status:'cancelled'} : input.tool==='mission_pause'
        ? {job_id:input.arguments.job_id,status:'running',pause_requested:true} : {tool:input.tool,provider_calls:0}}})
    const input={tool:'cost_estimate',arguments:{tool:'delegate',prompt:'estimate only'}}
    const result=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,input)
    expect(result.status).toBe(200)
    expect(result.body).toEqual({value:{tool:'cost_estimate',provider_calls:0}})
    expect(calls).toEqual([input])
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'delegate',arguments:{prompt:'x'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{...input,arguments:{prompt:'x',workspace:'C:\\private'}})).status).toBe(400)
    const handoff=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'handoff_export',arguments:{project_id:'project-a',mission_id:'mission-a'}})
    expect(handoff.status).toBe(200)
    const claimed=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_claim',arguments:{mission_id:'mission-a',identity:'codex',lease_ms:300000}})
    expect(claimed.status).toBe(200)
    const released=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_release',arguments:{mission_id:'mission-a',token:'fixture-lease-token'}})
    expect(released.status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_claim',arguments:{mission_id:'mission-a',identity:'codex',lease_ms:999}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_release',arguments:{mission_id:'mission-a',token:'x',workspace:'C:\\private'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_claim',arguments:{project_id:'project-other',mission_id:'mission-a',identity:'codex'}})).status).toBe(400)
    const proposals=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_staged_proposals',arguments:{mission_id:'mission-a'}})
    expect(proposals.status).toBe(200)
    const proposalPart=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_staged_proposal_read',arguments:{mission_id:'mission-a',task_id:'task-a',path:'src/a.ts',part:'proposal'}})
    expect(proposalPart.status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_staged_proposal_read',arguments:{mission_id:'mission-a',task_id:'task-a',path:'../secret',part:'proposal'}})).status).toBe(400)
    const proposalDiscard=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_staged_proposals_discard',arguments:{mission_id:'mission-a',expected_digest:'a'.repeat(64)}})
    expect(proposalDiscard.status).toBe(200)
    const reservations=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_reservations_list',arguments:{limit:25,offset:10}})
    expect(reservations.status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_reservations_list',arguments:{limit:201}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reservations_list',arguments:{limit:10,offset:5}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reservations_list',arguments:{project_id:'project-a'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reservations_list',arguments:{limit:201}})).status).toBe(400)
    const systemReview={attempt_id:'attempt-a',provider_call_id:'call-a',reservation_id:'reserve-a',expected_event_digest:'a'.repeat(64),evidence_kind:'provider_receipt',evidence_digest:'b'.repeat(64)}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reconcile',arguments:{action_id:'review-a',...systemReview}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reconcile',arguments:{action_id:'review-b',...systemReview,project_id:'project-a'}})).status).toBe(400)
    const systemDecision={action_id:'decision-a',resolves_action_id:'review-a',...systemReview,expected_open_digest:'c'.repeat(64),decision:'confirmed_not_applied'}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reconcile_decide',arguments:systemDecision})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reconcile_decide',arguments:{...systemDecision,decision:'confirmed_applied'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reconcile_decide',arguments:{...systemDecision,decision:'confirmed_applied',usage:{input_tokens:3,output_tokens:2,total_tokens:5,reported_cost_usd:0.001,cost_source:'provider_usage'}}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'budget_system_reconcile_decide',arguments:{...systemDecision,decision:'confirmed_applied',usage:{input_tokens:3,output_tokens:2,total_tokens:4,reported_cost_usd:0.001,cost_source:'provider_usage'}}})).status).toBe(400)
    const reconciliationArgs={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,plan_hash:'a'.repeat(64),expected_sequence:7}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_preview',arguments:reconciliationArgs})).status).toBe(200)
    const reconciliationAction={...reconciliationArgs,action_id:'review-a',expected_call_set_digest:'b'.repeat(64),reason:'receipt reviewed',evidence_kind:'provider_receipt',evidence_digest:'c'.repeat(64)}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_open',arguments:reconciliationAction})).status).toBe(200)
    const reconciliationDecision={...reconciliationAction,action_id:'decision-a',resolves_action_id:'review-a',expected_open_digest:'d'.repeat(64),decision:'confirmed_not_applied'}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_decide',arguments:reconciliationDecision})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_decide',arguments:{...reconciliationDecision,decision:'confirmed_applied'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_open',arguments:{...reconciliationAction,project_id:'project-other'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'memory_erase_preview',arguments:{mission_id:'mission-a'}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'memory_erase_preview',arguments:{mission_id:'../outside'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'memory_erase_confirm',arguments:{mission_id:'mission-a',challenge:'x'.repeat(32)}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'memory_erase_confirm',arguments:{mission_id:'mission-a',challenge:'short'}})).status).toBe(400)
    const redriveBase={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,plan_hash:'a'.repeat(64),
      expected_sequence:7,expected_call_set_digest:'b'.repeat(64),nodes:[{id:'task-a',prompt:'original task'}],reason:'verified pre-effect',evidence_kind:'provider_receipt',evidence_digest:'c'.repeat(64)}
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_redrive',arguments:{...redriveBase,action_id:'retry-a',
      resolves_terminal_action_id:'decision-a',expected_terminal_digest:'d'.repeat(64)}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_dlq_redrive',arguments:{...redriveBase,action_id:'dlq-a',expected_task_digest:'e'.repeat(64)}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_dlq_redrive',arguments:{...redriveBase,action_id:'dlq-a',expected_task_digest:'invalid'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_dlq_redrive_preview',arguments:{...reconciliationArgs,nodes:[{id:'task-a',prompt:'review'}]}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_reconciliation_preview',arguments:{...reconciliationArgs,project_id:'project-other'}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_task_dlq_redrive_preview',arguments:{...reconciliationArgs,nodes:[]}})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'memory_checkpoint',arguments:{mission_id:'mission-a',summary:'checkpoint',completed_tasks:['task-a']}})).status).toBe(200)
    expect((await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'memory_checkpoint',arguments:{mission_id:'mission-a',summary:'x',workspace:'C:\\private'}})).status).toBe(400)
    const playbook=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'playbook_get',arguments:{name:'audit_project',arguments:{goal:'inspect'}}})
    expect(playbook.status).toBe(200)
    const cancelled=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_cancel',arguments:{job_id:'job-runtime-1',lease_token:'fixture-lease-token'}})
    expect(cancelled).toMatchObject({status:200,body:{value:{job_id:'job-runtime-1',status:'cancelled'}}})
    expect(JSON.stringify(cancelled.body)).not.toContain('fixture-lease-token')
    const paused=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_pause',arguments:{job_id:'job-runtime-2',lease_token:'fixture-lease-token'}})
    expect(paused).toMatchObject({status:200,body:{value:{job_id:'job-runtime-2',status:'running',pause_requested:true}}})
    expect(JSON.stringify(paused.body)).not.toContain('fixture-lease-token')
    const resumed=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_resume',arguments:{job_id:'job-runtime-3',lease_token:'old-fixture-lease-token'}})
    expect(resumed).toMatchObject({status:200,body:{value:{job_id:`job-${'3'.repeat(36)}`,project_id:'project-a',mission_id:'mission-a',status:'queued',max_iterations:3,lease_token:'new-fixture-lease-token'}}})
    expect(JSON.stringify(resumed.body)).not.toContain('old-fixture-lease-token')
    const appResumed=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'mission_resume',arguments:{job_id:'job-app-paused'}})
    expect(appResumed).toMatchObject({status:200,body:{value:{job_id:`job-${'5'.repeat(36)}`,status:'resumed',job_status:'queued'}}})
    expect(JSON.stringify(appResumed.body)).not.toContain('lease_token')
    expect(calls).toHaveLength(26)
    const broken=await fixture({inspectAgentRuntimeTool:async input=>({job_id:input.arguments.job_id,status:'cancelled',lease_token:'private-lease-token'})})
    try {
      const rejected=await http(`${broken.descriptor.url}/v1/runtime/inspect`,broken.descriptor.token,{tool:'mission_cancel',arguments:{job_id:'job-runtime-1'}})
      expect(rejected.status).toBe(400)
      expect(JSON.stringify(rejected.body)).not.toContain('private-lease-token')
    } finally {
      await broken.bridge.close(); await rm(broken.root,{recursive:true,force:true})
      const index=active.findIndex(item=>item.root===broken.root)
      if(index>=0) active.splice(index,1)
    }
    const malformedResume=await fixture({inspectAgentRuntimeTool:async()=>({job_id:`job-${'4'.repeat(36)}`,project_id:'project-a',mission_id:'mission-a',status:'queued',
      lease_token:'new-fixture-lease-token',debug_path:'C:\\private\\runtime'})})
    try {
      const rejected=await http(`${malformedResume.descriptor.url}/v1/runtime/inspect`,malformedResume.descriptor.token,{tool:'mission_resume',arguments:{job_id:'job-runtime-4'}})
      expect(rejected.status).toBe(400)
      expect(JSON.stringify(rejected.body)).not.toContain('C:\\private\\runtime')
      expect(JSON.stringify(rejected.body)).not.toContain('new-fixture-lease-token')
    } finally {
      await malformedResume.bridge.close(); await rm(malformedResume.root,{recursive:true,force:true})
      const index=active.findIndex(item=>item.root===malformedResume.root)
      if(index>=0) active.splice(index,1)
    }
  })

  it('forwards only bounded, authenticated one-shot billable runtime tool requests',async()=>{
    const calls:unknown[]=[]
    const {descriptor}=await fixture({executeConsentedBillableTool:async input=>{calls.push(input);return {tool:input.tool,consent:'accepted'}}})
    const request={request_id:'123e4567-e89b-42d3-a456-426614174000',tool:'delegate',arguments:{prompt:'Review this bounded task'}}
    const result=await http(`${descriptor.url}/v1/runtime/execute-consented`,descriptor.token,request)
    expect(result.status).toBe(200)
    expect(result.body).toEqual({value:{tool:'delegate',consent:'accepted'}})
    expect(calls).toEqual([request])
    expect((await http(`${descriptor.url}/v1/runtime/execute-consented`,descriptor.token,{...request,tool:'health_check'})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/execute-consented`,descriptor.token,{...request,unexpected:true})).status).toBe(400)
    expect((await http(`${descriptor.url}/v1/runtime/execute-consented`,descriptor.token,{...request,request_id:'not-a-uuid'})).status).toBe(400)
  })

  it('returns only public Git state for an authenticated registered project inspection',async()=>{
    const calls:string[]=[]
    const {descriptor}=await fixture({inspectProject:async id=>{
      calls.push(id)
      return {repository:{status:'git',root:'C:/private/workspace',branch:'main',head:'a'.repeat(40),changed:2,secret:'private'}}
    }})
    const url=descriptor.url+'/v1/project/inspect'
    const result=await http(url,descriptor.token,{project_id:projectId})
    expect(result.status).toBe(200)
    expect(result.body).toEqual({project_id:projectId,repository:{status:'git',branch:'main',head:'a'.repeat(40),changed:2}})
    expect((await http(url,undefined,{project_id:projectId})).status).not.toBe(200)
    expect((await http(url,descriptor.token,{project_id:projectId,path:'C:/other'})).status).toBe(400)
    expect((await http(url,descriptor.token,{project_id:'../other'})).status).toBe(400)
    expect(calls).toEqual([projectId])
  })

  it('projects account status without gateway URLs or credential-shaped fields',async()=>{
    const raw={accounts:[{provider:'codex-cli',label:'OpenAI Codex',installed:true,logged_in:true,method:'chatgpt',policy_blocked:false,
      login:'codex login',verified_text_response_adapter:true,selected:true}],discovered:[],selection:'codex-cli',order:'local first',note:'No model calls.',
      gateways:[{provider:'omniroute',configured:true,base_url:'https://user:secret@private.example/v1',tier:'mixed'}]}
    const {descriptor}=await fixture({inspectAgentRuntimeTool:async()=>raw})
    const result=await http(`${descriptor.url}/v1/runtime/inspect`,descriptor.token,{tool:'account_status',arguments:{refresh:false}})
    expect(result.status).toBe(200)
    expect(JSON.stringify(result.body)).toContain('codex-cli')
    expect(JSON.stringify(result.body)).toContain('configured')
    expect(JSON.stringify(result.body)).not.toContain('private.example')
    expect(JSON.stringify(result.body)).not.toContain('secret')
    const invalid={accounts:[],discovered:[],selection:'off',order:'safe',note:'safe',gateways:[{provider:'omniroute',configured:true,api_key:'secret'}]}
    const broken=await fixture({inspectAgentRuntimeTool:async()=>invalid})
    try {
      const denied=await http(`${broken.descriptor.url}/v1/runtime/inspect`,broken.descriptor.token,{tool:'account_status',arguments:{}})
      expect(denied.status).not.toBe(200)
      expect(JSON.stringify(denied.body)).not.toContain('secret')
    } finally {
      await broken.bridge.close(); await rm(broken.root,{recursive:true,force:true})
      const index=active.findIndex(item=>item.root===broken.root)
      if(index>=0) active.splice(index,1)
    }
  })
})

it('validates runtime mission list pagination and rejects project overrides', async () => {
  const calls: unknown[] = []
  const {descriptor} = await fixture({inspectAgentRuntimeTool: async input => {
    calls.push(input)
    return {missions: [], total: 0}
  }})
  const url = `${descriptor.url}/v1/runtime/inspect`
  for (const args of [{limit: 0}, {limit: 201}, {cursor: 'bad'}, {project_id: 'other'}]) {
    expect((await http(url, descriptor.token, {tool: 'mission_list', arguments: args})).status).toBe(400)
  }
  const input = {tool: 'mission_list', arguments: {limit: 10, cursor: '0'}}
  expect((await http(url, descriptor.token, input)).body).toEqual({value: {missions: [], total: 0}})
  expect(calls).toEqual([input])
})
