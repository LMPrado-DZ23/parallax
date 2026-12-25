import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { startDz23McpRuntimeBridge } from '../main/dz23-mcp-runtime-bridge'
import { initializeAuthorizedProject } from '../main/dz23-project-initialization'
import { Dz23MissionRuntimeSession } from '../main/dz23-mission-runtime-session'
import { createParallaxServer } from './server'

const tempRoots:string[]=[]
const cleanupActions:Array<()=>Promise<unknown>>=[]
const runtimeSessions:Dz23MissionRuntimeSession[]=[]
const projectId=`parallax-${'a'.repeat(32)}`

afterEach(async()=>{
  const errors:unknown[]=[]
  for(const operations of [
    cleanupActions.splice(0).reverse().map(cleanup=>cleanup()),
    runtimeSessions.splice(0).map(session=>session.close()),
    tempRoots.splice(0).map(root=>rm(root,{recursive:true,force:true})),
  ]) {
    const results=await Promise.allSettled(operations)
    errors.push(...results.filter((result):result is PromiseRejectedResult=>result.status==='rejected').map(result=>result.reason))
  }
  if(errors.length) throw new AggregateError(errors,'MCP runtime integration cleanup failed')
})

describe('MCP desktop runtime integration over authenticated loopback HTTP',()=>{
  it('uses the packaged server tools through the local bridge without exposing profile paths',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-bridge-integration-'))
    tempRoots.push(root)
    const starts:unknown[]=[]
    const providerStarts:unknown[]=[]
    const initializedProjects:unknown[]=[]
    let projectInitFailure:unknown
    let desktopWriteUncertain=false
    const missions=new Map<string,{project_id:string;mission_id:string;status:string;goal:string;next_action:string}>()
    missions.set('mission-existing',{project_id:projectId,mission_id:'mission-existing',status:'paused',goal:'Existing mission',next_action:'review'})
    const registeredWorkspace=join(root,'registered-workspace')
    await mkdir(registeredWorkspace)
    const session=new Dz23MissionRuntimeSession({projectId,stateDir:join(root,'runtime-state'),
      runtimeRoot:resolve(process.cwd(),'integrations/agents-runtime'),timeoutMs:15_000})
    runtimeSessions.push(session)
    const ensureRuntimeStarted=session as unknown as {ensureStarted:()=>Promise<void>}
    const runtimeCall=session as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>}
    const bridge=await startDz23McpRuntimeBridge({dataDir:root,
      initializeProject:async input=>{
        try {
          await ensureRuntimeStarted.ensureStarted()
          await initializeAuthorizedProject(input,{registeredProjectId:projectId,registeredWorkspace,
            selectedProjectId:projectId,selectedWorkspace:registeredWorkspace},fields=>{
            initializedProjects.push(fields)
            return runtimeCall.call('project_init',fields)
          })
        } catch(error) { projectInitFailure=error; throw error }
        return {project_id:input.project_id,status:'initialized'}
      },
      listProjects:async()=>[{project_id:projectId,name:'Integration fixture',available:true,path:'C:\\private\\workspace'}],
      listCliInventory:async()=>[{id:'gemini-cli',desktop_id:'gemini',version:null,version_state:'not_checked',aliases:['gemini'],label:'Gemini CLI',category:'official',installed:true,text_response_adapter:false,agent_task_adapter:false,matches:[{alias:'gemini',executable:'gemini.cmd'}],capability:'discovery_only',authentication_state:'not_checked',task_adapter_state:'unavailable',verification_state:'not_run',next_check:'desktop_cli_version_scan_required',status:'cli_detected_task_execution_unavailable'}],
      listAcpProfiles:async()=>[{id:`parallax-acp-${'b'.repeat(32)}`,version:'digest-v1',image:'private/image',executable:'C:\\private\\agent.exe'}],
      providerInventory:async()=>({ok:true,providers:[{name:'OpenAI',base_url:'https://private.example/v1',models:[{id:'gpt-test',label:'GPT Test'}],auth_type:'oauth',protocol:'responses',auth:{kind:'oauth',connected:true,account_id:'private-account',access_token:'secret'}}],models:[{value:'OpenAI/gpt-test',label:'GPT Test · OpenAI'}],active_model:'OpenAI/gpt-test',model_count:1}),
      providerCatalog:async()=>({ok:true,catalog:[{id:'openai',label:'OpenAI',kind:'api_key',protocol:'chat',base_url:'https://private.example/v1',description:'hidden',env_key:'PRIVATE_KEY',models:'gpt-test|GPT Test'}]}),
      providerGatewayStatus:async()=>({ok:true,running:true,requests:7,errors:0,avg_ms:8.5,uptime_s:300,port:4321,by_provider:{OpenAI:7},events:[{path:'private',prompt:'secret'}]}),
      listDesktopTargets:async()=>({ok:true,targets:[{id:'claude_code',name:'Claude Code',desc:'Terminal e IDEs',protocol:'anthropic',installed:true,connected:false,gateway_running:false},{id:'claude_desktop',name:'Claude Desktop',desc:'App para computador',protocol:'anthropic',installed:false,connected:false,gateway_running:false,profile_found:false},{id:'codex',name:'Codex Desktop',desc:'App para computador',protocol:'openai',installed:true,connected:false,gateway_running:false,port:4321}]}),
      changeDesktopTarget:async input=>({status:desktopWriteUncertain?'unconfirmed':input.action==='connect'?'connected':'disconnected',...input,port:4321}),
      beginProviderOAuth:async input=>({status:'started',...input,source:'codex',url:'https://auth.example/private',state:'private-oauth-state'}),
      cancelProviderOAuth:async input=>({status:'cancelled',...input,state:'private-oauth-state'}),
      listMissions:async input=>({missions:[...missions.values()].filter(item=>item.project_id===input.project_id),total:missions.size}),
      missionStatus:async input=>{
        const mission=missions.get(input.mission_id)
        if (!mission || mission.project_id!==input.project_id) throw new Error('Mission not found')
        return {...mission,job_receipts:[],counts:{},usage:{},active_reservations:{}}
      },
      startAcpMission:async input=>{
        starts.push(input)
        const request=input as Record<string,unknown>
        const mission={project_id:String(request.project_id),mission_id:'mission-new',status:'queued',
          goal:String(request.goal),next_action:'execute'}
        missions.set(mission.mission_id,mission)
        return {status:'started',project_id:mission.project_id,mission_id:mission.mission_id,job_id:`job-${'c'.repeat(36)}`,job_status:mission.status}
      },
      startProviderMission:async input=>{
        providerStarts.push(input)
        const request=input.request as Record<string,unknown>
        return {status:'started',project_id:String(request.project_id),mission_id:'mcp-provider',job_id:`job-${'e'.repeat(36)}`,job_status:'queued'}
      },
      pauseMission:async input=>{
        const mission=missions.get(input.mission_id)
        if (mission?.project_id===input.project_id) mission.status='paused'
        return {status:'paused',...input,job_id:`job-${'c'.repeat(36)}`,pause_requested:true}
      },
      resumeMission:async input=>{
        const mission=missions.get(input.mission_id)
        if (mission?.project_id===input.project_id) mission.status='running'
        return {status:'resumed',...input,job_id:`job-${'d'.repeat(36)}`,job_status:'queued'}
      },
      cancelMission:async input=>{
        const mission=missions.get(input.mission_id)
        if (mission?.project_id===input.project_id) mission.status='cancelled'
        return {status:'cancelled',project_id:input.project_id,mission_id:input.mission_id}
      },
      inspectAgentRuntimeTool:async input=>input.tool==='account_status'
        ? {accounts:[{provider:'codex-cli',label:'OpenAI Codex',installed:true,logged_in:true,method:'chatgpt',policy_blocked:false,login:'codex login',verified_text_response_adapter:true,selected:true}],
          discovered:[],selection:'codex-cli',gateways:[{provider:'omniroute',configured:true,base_url:'https://private-user:private-token@example.invalid/v1',tier:'mixed'}],order:'local first',note:'No model calls.'}
        : input.tool==='mission_pause'?{job_id:input.arguments.job_id,status:'running',pause_requested:true,lease_token:'private-lease-token'}
          : input.tool==='mission_cancel'?{job_id:input.arguments.job_id,status:'cancelled',lease_token:'private-lease-token'}
          : input.tool==='discover_models'?[{provider:'openai',base_url:'https://private.example/v1',ok:true,models:[{id:'gpt-test',owned_by:'test',api_key:'secret'}],count:1,kind:'ok',error:'private-error'}]
          : {tool:input.tool,arguments:input.arguments,provider_calls:0},
    })
    cleanupActions.push(()=>bridge.close())
    const server=createParallaxServer({env:{},dataDir:root,openUrl:async()=>undefined})
    cleanupActions.push(()=>server.close())
    const client=new Client({name:'desktop-bridge-integration-test',version:'1.0.0'})
    cleanupActions.push(()=>client.close())
    const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair()
    await server.server.connect(serverTransport);await client.connect(clientTransport)

    const projects=await client.callTool({name:'list_projects',arguments:{}})
    const profiles=await client.callTool({name:'acp_profiles',arguments:{}})
    const inventory=await client.callTool({name:'cli_inventory',arguments:{}})
    const providers=await client.callTool({name:'provider_inventory',arguments:{}})
    const catalog=await client.callTool({name:'provider_catalog',arguments:{}})
    const gateway=await client.callTool({name:'provider_gateway_status',arguments:{}})
    const destinations=await client.callTool({name:'desktop_targets',arguments:{}})
    expect(JSON.stringify(projects)).toContain('Integration fixture')
    expect(JSON.stringify(projects)).not.toContain('private')
    const projectInit=await client.callTool({name:'project_init',arguments:{project_id:projectId}})
    expect(projectInitFailure).toBeUndefined()
    expect(JSON.stringify(projectInit)).toContain('initialized')
    expect(initializedProjects).toEqual([{project_id:projectId,workspace:registeredWorkspace,repository:registeredWorkspace}])
    const projectInitMetadata=await client.callTool({name:'project_init',arguments:{project_id:projectId,
      workspace:registeredWorkspace,repository:'https://example.invalid/repo',branch:'feature/integration'}})
    expect(JSON.stringify(projectInitMetadata)).toContain('initialized')
    expect(initializedProjects).toEqual([
      {project_id:projectId,workspace:registeredWorkspace,repository:registeredWorkspace},
      {project_id:projectId,workspace:registeredWorkspace,repository:'https://example.invalid/repo',branch:'feature/integration'},
    ])
    const persisted=JSON.parse(await readFile(join(root,'runtime-state','projects',projectId,'project.json'),'utf8'))
    expect(persisted).toMatchObject({project_id:projectId,workspace:registeredWorkspace,
      repository:'https://example.invalid/repo',branch:'feature/integration'})
    const otherWorkspace=join(root,'other-workspace')
    await mkdir(otherWorkspace)
    const rejectedInit=await client.callTool({name:'project_init',arguments:{project_id:projectId,
      workspace:otherWorkspace,repository:'https://example.invalid/other.git',branch:'feature/other'}})
    expect(rejectedInit.isError).toBe(true)
    expect(initializedProjects).toHaveLength(2)
    const afterRejectedInit=JSON.parse(await readFile(join(root,'runtime-state','projects',projectId,'project.json'),'utf8'))
    expect(afterRejectedInit).toEqual(persisted)
    expect(JSON.stringify(profiles)).toContain(`parallax-acp-${'b'.repeat(32)}`)
    expect(JSON.stringify(profiles)).not.toContain('private')
    expect(JSON.stringify(inventory)).toContain('discovery_only')
    expect(JSON.stringify(inventory)).toContain('agent_task_adapter')
    expect(JSON.stringify(providers)).toContain('OpenAI/gpt-test')
    expect(JSON.stringify(providers)).not.toContain('private')
    expect(JSON.stringify(providers)).not.toContain('secret')
    expect(JSON.stringify(catalog)).toContain('GPT Test')
    expect(JSON.stringify(catalog)).not.toContain('private')
    expect(JSON.stringify(catalog)).not.toContain('PRIVATE_KEY')
    expect(JSON.stringify(gateway)).toContain('average_latency_ms')
    expect(JSON.stringify(gateway)).not.toContain('OpenAI')
    expect(JSON.stringify(gateway)).not.toContain('4321')
    expect(JSON.stringify(destinations)).toContain('Codex Desktop')
    expect(JSON.stringify(destinations)).not.toContain('4321')
    const targetAction=await client.callTool({name:'desktop_target_action',arguments:{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ed',target_id:'codex',action:'connect'}})
    expect(JSON.stringify(targetAction)).toContain('connected')
    expect(JSON.stringify(targetAction)).not.toContain('4321')
    desktopWriteUncertain=true
    const uncertain=await client.callTool({name:'desktop_target_action',arguments:{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ee',target_id:'codex',action:'connect'}})
    expect(uncertain.isError).not.toBe(true)
    expect(JSON.stringify(uncertain)).toContain('unconfirmed')
    expect(JSON.stringify(uncertain)).not.toContain('4321')
    const oauth=await client.callTool({name:'provider_oauth_begin',arguments:{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',provider_name:'OpenAI'}})
    expect(JSON.stringify(oauth)).toContain('started')
    expect(JSON.stringify(oauth)).not.toContain('private-oauth-state')
    expect(JSON.stringify(oauth)).not.toContain('https://auth.example')
    const oauthCancel=await client.callTool({name:'provider_oauth_cancel',arguments:{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',provider_name:'OpenAI'}})
    expect(JSON.stringify(oauthCancel)).toContain('cancelled')

    const providerRequest={project_id:projectId,goal:'Run a bounded implementation and independent review.',
      acceptance_criteria:['The assigned change is reviewed.'],plan:{nodes:[
        {id:'implement',role:'worker',prompt:'Implement the requested bounded change.',task_type:'code',executor:'delegate',target:'openai:gpt-test'},
        {id:'review',role:'reviewer',prompt:'Review the implementation independently.',task_type:'review',executor:'delegate',target:'anthropic:claude-test',depends_on:['implement']},
      ]},targets:[
        {providerId:'openai',model:'gpt-test',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
        {providerId:'anthropic',model:'claude-test',baseURL:'https://api.anthropic.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
      ],dailyLimitUsd:0.10,callLimitUsd:0.05,maxCalls:2,routingMode:'manual'}
    for (const tool of ['cli_mission_review_start','cli_mission_patch_start'] as const) {
      const cli=await client.callTool({name:tool,arguments:{project_id:projectId,mission_id:'mission-cli',goal:'Review changes',prompt:'Inspect selected evidence',cli_id:'codex',evidence_paths:['src/file.ts']}})
      expect(cli.isError,JSON.stringify(cli)).not.toBe(true)
      expect(JSON.stringify(cli)).toContain(tool)
      expect(JSON.stringify(cli)).toContain('src/file.ts')
    }
    const patchRead=await client.callTool({name:'cli_mission_patch_read',arguments:{mission_id:'patch-1',task_id:'cli-patch'}})
    expect(patchRead.isError,JSON.stringify(patchRead)).not.toBe(true)
    expect(JSON.stringify(patchRead)).toContain('cli_mission_patch_read')
    const audit=await client.callTool({name:'cli_mission_patch_audit_start',arguments:{project_id:projectId,mission_id:'audit-1',source_mission_id:'patch-1',source_sha256:'a'.repeat(64),goal:'Audit patch',cli_id:'claude'}})
    expect(audit.isError,JSON.stringify(audit)).not.toBe(true)
    expect(JSON.stringify(audit)).toContain('cli_mission_patch_audit_start')
    const providerStart=await client.callTool({name:'mission_start_provider',arguments:{
      request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',request:providerRequest}})
    expect(JSON.stringify(providerStart)).toContain('mcp-provider')
    expect(providerStarts).toEqual([{request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',request:providerRequest}])

    const start=await client.callTool({name:'mission_start_acp',arguments:{request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',
      project_id:projectId,goal:'Run executor and independent review',executor_profile_id:`parallax-acp-${'b'.repeat(32)}`,
      reviewer_profile_id:`parallax-acp-${'e'.repeat(32)}`}})
    expect(JSON.stringify(start)).toContain('mission-new')
    expect(starts).toHaveLength(1)
    expect((starts[0] as Record<string,unknown>).request_id).toBe('8ac2a930-9b4a-4e74-994b-300f376982eb')

    const startedList=await client.callTool({name:'mission_list',arguments:{project_id:projectId}})
    const startedStatus=await client.callTool({name:'mission_status',arguments:{project_id:projectId,mission_id:'mission-new'}})
    expect(JSON.stringify(startedList)).toContain('mission-new')
    expect(JSON.stringify(startedStatus)).toContain('mission-new')
    expect(JSON.stringify(startedStatus)).toContain('queued')
    expect(JSON.stringify(startedStatus)).toContain('Run executor and independent review')
    const estimate=await client.callTool({name:'cost_estimate',arguments:{tool:'delegate',prompt:'integration estimate'}})
    expect(JSON.stringify(estimate)).toContain('provider_calls')
    expect(JSON.stringify(estimate)).toContain('integration estimate')
    const routing=await client.callTool({name:'routing_explain',arguments:{task_type:'review',complexity_signals:{filesTouched:2}}})
    expect(JSON.stringify(routing)).toContain('routing_explain')
    const jobStatus=await client.callTool({name:'mission_status_job',arguments:{job_id:'job-local-1',project_id:'project-a',mission_id:'mission-a'}})
    expect(JSON.stringify(jobStatus)).toContain('mission_status_job')
    const accountStatus=await client.callTool({name:'account_status',arguments:{refresh:false}})
    expect(JSON.stringify(accountStatus)).toContain('codex-cli')
    expect(JSON.stringify(accountStatus)).not.toContain('private-token')
    expect(JSON.stringify(accountStatus)).not.toContain('example.invalid')
    const modelCatalog=await client.callTool({name:'discover_models',arguments:{provider:'openai',cache_only:true}})
    expect(JSON.stringify(modelCatalog)).toContain('gpt-test')
    expect(JSON.stringify(modelCatalog)).not.toContain('private.example')
    expect(JSON.stringify(modelCatalog)).not.toContain('private-error')
    expect(JSON.stringify(modelCatalog)).not.toContain('secret')
    const runtimeJobCancel=await client.callTool({name:'mission_cancel',arguments:{job_id:'job-runtime-1'}})
    expect(runtimeJobCancel.isError).toBe(true)
    expect(JSON.stringify(runtimeJobCancel)).not.toContain('private-lease-token')
    const runtimeJobPause=await client.callTool({name:'mission_pause',arguments:{job_id:'job-runtime-2'}})
    expect(runtimeJobPause.isError).toBe(true)
    expect(JSON.stringify(runtimeJobPause)).not.toContain('private-lease-token')

    const paused=await client.callTool({name:'mission_pause',arguments:{project_id:projectId,mission_id:'mission-new'}})
    const resumed=await client.callTool({name:'mission_resume',arguments:{project_id:projectId,mission_id:'mission-new'}})
    const cancelled=await client.callTool({name:'mission_cancel',arguments:{project_id:projectId,mission_id:'mission-new'}})
    expect(JSON.stringify(paused)).toContain('pause_requested')
    expect(JSON.stringify(resumed)).toContain('resumed')
    expect(JSON.stringify(cancelled)).toContain('cancelled')
    const terminalStatus=await client.callTool({name:'mission_status',arguments:{project_id:projectId,mission_id:'mission-new'}})
    expect(JSON.stringify(terminalStatus)).toContain('cancelled')
  },60_000)
})
