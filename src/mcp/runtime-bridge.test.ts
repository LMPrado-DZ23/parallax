import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createParallaxRuntimeBridge } from './runtime-bridge'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root,{recursive:true,force:true}) })

describe('Parallax MCP runtime bridge client', () => {
  it('forwards a bounded CLI review request through the authenticated local desktop bridge', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"value":{"job_id":"job-cli-review"}}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const arguments_={project_id:`parallax-${'a'.repeat(32)}`,mission_id:'review-1',goal:'Independent review',prompt:'Review supplied evidence',cli_id:'codex',acceptance_criteria:['Evidence-based findings']}
    await expect(bridge.inspectAgentRuntimeTool?.({tool:'cli_mission_review_start',arguments:arguments_})).resolves.toEqual({value:{job_id:'job-cli-review'}})
    expect(calls).toEqual([{url:'http://127.0.0.1:43210/v1/runtime/inspect',body:{tool:'cli_mission_review_start',arguments:arguments_}}])
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'cli_mission_review_start',arguments:{...arguments_,environment:{PATH:'unsafe'}}})).toThrow(/invalid Parallax runtime inspection/)
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'cli_mission_review_start',arguments:{...arguments_,cli_id:'../other'}})).toThrow('invalid Parallax CLI review request')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'cli_mission_review_start',arguments:{project_id:arguments_.project_id}})).toThrow('invalid Parallax CLI review request')
  })

  it('forwards exact patch validation approval data and rejects unsafe requests before transport',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const calls:Array<{url:string;body:unknown;signal?:AbortSignal}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body)),signal:init?.signal as AbortSignal});return new Response('{"value":{"status":"approved"}}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const patch='diff --git a/src/a.ts b/src/a.ts\n'
    await expect(bridge.inspectAgentRuntimeTool?.({tool:'patch_validate_approve',arguments:{patch,command:'npm test',timeout_ms:30000}})).resolves.toEqual({value:{status:'approved'}})
    expect(calls[0]?.url).toBe('http://127.0.0.1:43210/v1/runtime/inspect')
    expect(calls[0]?.body).toEqual({tool:'patch_validate_approve',arguments:{patch,command:'npm test',timeout_ms:30000}})
    expect(calls[0]?.signal?.aborted).toBe(false)
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'patch_validate_approve',arguments:{patch,command:'npm test\nmalicious'}})).toThrow(/patch validation approval/i)
  })

  it('forwards owner-consented agent dispatch through the authenticated local desktop bridge',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"value":{"ok":true,"provider_calls":0}}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const request={request_id:'123e4567-e89b-42d3-a456-426614174000',tool:'delegate' as const,arguments:{prompt:'offline contract test',idempotency_key:'test-key-0001'}}
    await expect(bridge.executeConsentedBillableTool?.(request)).resolves.toEqual({value:{ok:true,provider_calls:0}})
    expect(calls).toEqual([{url:'http://127.0.0.1:43210/v1/runtime/execute-consented',body:request}])
    expect(()=>bridge.executeConsentedBillableTool?.({...request,tool:'health_check' as never})).toThrow(/consented runtime dispatch/i)
  })

  it('routes patch execution and status/cancel controls through the local desktop bridge',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"value":{"status":"running"}}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const project_id=`parallax-${'a'.repeat(32)}`
    await bridge.inspectAgentRuntimeTool?.({tool:'patch_validate',arguments:{patch:'diff',command:'npm test',approval_token:'x'.repeat(32)}})
    await bridge.inspectAgentRuntimeTool?.({tool:'patch_validate_status',arguments:{project_id,job_id:`job-${'1'.repeat(36)}`}})
    await bridge.inspectAgentRuntimeTool?.({tool:'patch_validate_cancel',arguments:{project_id,job_id:`job-${'1'.repeat(36)}`}})
    expect(calls.map(call=>call.body)).toEqual([
      {tool:'patch_validate',arguments:{patch:'diff',command:'npm test',approval_token:'x'.repeat(32)}},
      {tool:'patch_validate_status',arguments:{project_id,job_id:`job-${'1'.repeat(36)}`}},
      {tool:'patch_validate_cancel',arguments:{project_id,job_id:`job-${'1'.repeat(36)}`}},
    ])
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'patch_validate_status',arguments:{project_id:'other',job_id:'../bad'}})).toThrow(/patch validation job request/i)
  })

  it('accepts a maximally escaped bounded result response', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const content='\u0001'.repeat(262144)
    const fetchImpl:typeof fetch=async()=>new Response(JSON.stringify({status:'read',content}))
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    await expect(bridge.readStoredResult!({request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',result_id:'a'.repeat(16)}))
      .resolves.toMatchObject({status:'read',content})
  })

  it('rejects oversized responses while reading the stream', async () => {
    const root = await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const fetchImpl: typeof fetch = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); controller.close() },
    }),{status:200})
    const bridge = createParallaxRuntimeBridge(root,fetchImpl)
    await expect(bridge.listProjects()).rejects.toThrow('oversized response')
  })

  it('routes lifecycle controls to the matching desktop endpoints', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'b'.repeat(64)}))
    const paths:string[]=[]
    const fetchImpl:typeof fetch=async input=>{paths.push(String(input));return new Response('{"status":"ok"}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const input={project_id:`parallax-${'a'.repeat(32)}`,mission_id:'mission-1'}
    await bridge.pauseMission(input);await bridge.resumeMission(input);await bridge.cancelMission(input)
    expect(paths).toEqual(['http://127.0.0.1:43210/v1/missions/pause','http://127.0.0.1:43210/v1/missions/resume','http://127.0.0.1:43210/v1/missions/cancel'])
    expect(()=>bridge.pauseMission({...input,mission_id:'../outside'})).toThrow('invalid Parallax mission action')
  })

  it('uses an initialization-specific timeout longer than runtime startup and the project-init call bounds', async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'c'.repeat(64)}))
    const paths:string[]=[]
    const fetchImpl:typeof fetch=async(input,init)=>{paths.push(String(input));expect(init?.signal?.aborted).toBe(false);return new Response('{"project_id":"parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","status":"initialized"}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const timeoutSpy=vi.spyOn(AbortSignal,'timeout')
    try {
      const controller=new AbortController()
      await expect(bridge.initializeProject?.({project_id:`parallax-${'a'.repeat(32)}`},{signal:controller.signal})).resolves.toMatchObject({status:'initialized'})
      expect(paths).toEqual(['http://127.0.0.1:43210/v1/projects/initialize'])
      expect(timeoutSpy).toHaveBeenCalledWith(35_000)
    } finally { timeoutSpy.mockRestore() }
  })

  it('propagates caller cancellation while project initialization is in flight',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'c'.repeat(64)}))
    let fetchSignal!:AbortSignal
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const fetchImpl:typeof fetch=async(_input,init)=>{
      fetchSignal=init?.signal as AbortSignal
      entered()
      return new Promise<Response>((_resolve,reject)=>fetchSignal.addEventListener('abort',()=>reject(fetchSignal.reason),{once:true}))
    }
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const controller=new AbortController()
    const pending=bridge.initializeProject?.({project_id:`parallax-${'a'.repeat(32)}`},{signal:controller.signal})
    await reached
    controller.abort()
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(fetchSignal.aborted).toBe(true)
  })

  it('validates and forwards an adaptive ACP candidate pool without renderer-selected profiles', async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'d'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"status":"started"}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const request={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',project_id:`parallax-${'a'.repeat(32)}`,goal:'Route by bounded task complexity',
      routing_mode:'adaptive' as const,candidate_profile_ids:[`parallax-acp-${'1'.repeat(32)}`,`parallax-acp-${'2'.repeat(32)}`]}
    await bridge.startAcpMission(request)
    expect(calls).toEqual([{url:'http://127.0.0.1:43210/v1/missions/start-acp',body:request}])
    await expect(()=>bridge.startAcpMission({...request,candidate_profile_ids:[request.candidate_profile_ids[0],request.candidate_profile_ids[0]]})).toThrow(/invalid Parallax ACP/i)
  })

  it('forwards a provider mission request under its stable MCP request id',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'f'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"status":"cancelled"}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const input={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',request:{project_id:`parallax-${'a'.repeat(32)}`,goal:'bounded test'}}
    await bridge.startProviderMission?.(input)
    expect(calls).toEqual([{url:'http://127.0.0.1:43210/v1/missions/start-provider',body:input}])
    expect(()=>bridge.startProviderMission?.({...input,request_id:'invalid'})).toThrow(/invalid Parallax provider mission/i)
  })

  it('propagates MCP cancellation to an in-flight desktop request', async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'b'.repeat(64)}))
    let fetchSignal!:AbortSignal
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const fetchImpl:typeof fetch=async(_input,init)=>{
      fetchSignal=init?.signal as AbortSignal
      entered()
      return new Promise<Response>((_resolve,reject)=>fetchSignal.addEventListener('abort',()=>reject(fetchSignal.reason),{once:true}))
    }
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const abort=new AbortController()
    const pending=bridge.cancelMission({project_id:`parallax-${'a'.repeat(32)}`,mission_id:'mission-1'},{signal:abort.signal})
    await reached
    abort.abort()
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(fetchSignal.aborted).toBe(true)
  })

  it('reads CLI discovery from the local runtime without launching a binary', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'c'.repeat(64)}))
    const paths:string[]=[]
    const fetchImpl:typeof fetch=async input=>{paths.push(String(input));return new Response('{"agents":[]}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    await expect(bridge.listCliInventory()).resolves.toEqual({agents:[]})
    expect(paths).toEqual(['http://127.0.0.1:43210/v1/agents/cli-inventory'])
  })

  it('reads local inference destination state without changing client configuration', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'e'.repeat(64)}))
    const paths:string[]=[]
    const fetchImpl:typeof fetch=async input=>{paths.push(String(input));return new Response('{"targets":[]}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    await expect(bridge.listDesktopTargets()).resolves.toEqual({targets:[]})
    expect(paths).toEqual(['http://127.0.0.1:43210/v1/providers/desktop-targets'])
  })

  it('validates destination action requests before the authenticated local call', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'f'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async (input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"status":"connected"}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const request={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',target_id:'codex' as const,action:'connect' as const}
    await bridge.changeDesktopTarget(request)
    expect(calls).toEqual([{url:'http://127.0.0.1:43210/v1/providers/desktop-target-action',body:request}])
    expect(()=>bridge.changeDesktopTarget({...request,target_id:'../../outside' as never})).toThrow('invalid Parallax desktop target action')
  })

  it('routes read-only provider catalogue and aggregate gateway status calls', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const paths:string[]=[]
    const fetchImpl:typeof fetch=async input=>{paths.push(String(input));return new Response('{}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    await bridge.providerCatalog()
    await bridge.providerGatewayStatus()
    expect(paths).toEqual(['http://127.0.0.1:43210/v1/providers/catalog','http://127.0.0.1:43210/v1/providers/gateway-status'])
  })

  it('validates project-scoped workspace inspection before sending it to desktop', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'d'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async (input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"project_id":"parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","path":"src/a.ts"}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    const project_id=`parallax-${'a'.repeat(32)}`
    await bridge.inspectWorkspace?.({project_id,tool:'workspace_read',arguments:{path:'src/a.ts'}})
    expect(calls[0]).toMatchObject({url:'http://127.0.0.1:43210/v1/workspace/inspect',body:{project_id,tool:'workspace_read',arguments:{path:'src/a.ts'}}})
    expect(()=>bridge.inspectWorkspace?.({project_id,tool:'workspace_read',arguments:{path:'../outside'}})).toThrow('invalid Parallax workspace read')
    expect(()=>bridge.inspectWorkspace?.({project_id,tool:'workspace_search',arguments:{query:'x',max_results:201}})).toThrow('invalid Parallax workspace search')
  })

  it('routes only the three explicitly read-only DZ23 runtime inspections',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-mcp-client-'))
    roots.push(root)
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'e'.repeat(64)}))
    const calls:Array<{url:string;body:unknown}> = []
    const fetchImpl:typeof fetch=async(input,init)=>{calls.push({url:String(input),body:JSON.parse(String(init?.body))});return new Response('{"value":{"ok":true}}',{status:200})}
    const bridge=createParallaxRuntimeBridge(root,fetchImpl)
    await bridge.inspectAgentRuntimeTool?.({tool:'cost_estimate',arguments:{tool:'delegate',prompt:'local estimate'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'handoff_export',arguments:{project_id:'project-a',mission_id:'mission-a'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'playbook_get',arguments:{name:'audit_project',arguments:{goal:'inspect'}}})
    await bridge.inspectAgentRuntimeTool?.({tool:'account_status',arguments:{refresh:false}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_pause',arguments:{job_id:'job-runtime-2',lease_token:'fixture-lease'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_cancel',arguments:{job_id:'job-runtime-1',lease_token:'fixture-lease'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_claim',arguments:{mission_id:'mission-a',identity:'codex',lease_ms:300000}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_release',arguments:{mission_id:'mission-a',token:'fixture-lease'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_staged_proposals',arguments:{mission_id:'mission-a'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_staged_proposal_read',arguments:{mission_id:'mission-a',task_id:'task-a',path:'src/a.ts',part:'proposal'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'budget_reservations_list',arguments:{limit:25,offset:10}})
    const reconciliation={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,plan_hash:'a'.repeat(64),expected_sequence:7}
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_task_reconciliation_preview',arguments:reconciliation})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_task_dlq_redrive_preview',arguments:{...reconciliation,nodes:[{id:'task-a',prompt:'review'}]}})
    const checkpoint={mission_id:'mission-a',summary:'local checkpoint',completed_tasks:['review']}
    await bridge.inspectAgentRuntimeTool?.({tool:'memory_checkpoint',arguments:checkpoint})
    await bridge.inspectAgentRuntimeTool?.({tool:'budget_system_reservations_list',arguments:{limit:10,offset:5}})
    const systemReview={attempt_id:'attempt-a',provider_call_id:'call-a',reservation_id:'reserve-a',expected_event_digest:'a'.repeat(64),evidence_kind:'provider_receipt',evidence_digest:'b'.repeat(64)}
    await bridge.inspectAgentRuntimeTool?.({tool:'budget_system_reconcile',arguments:{action_id:'review-a',...systemReview}})
    await bridge.inspectAgentRuntimeTool?.({tool:'budget_system_reconcile_decide',arguments:{action_id:'decision-a',resolves_action_id:'review-a',...systemReview,expected_open_digest:'c'.repeat(64),decision:'confirmed_not_applied'}})
    const missionReview={mission_id:'mission-a',action_id:'mission-review-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',
      task_generation:2,plan_hash:'a'.repeat(64),expected_sequence:7,expected_call_set_digest:'b'.repeat(64),reason:'receipt reviewed',evidence_kind:'provider_receipt',evidence_digest:'c'.repeat(64)}
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_task_reconciliation_open',arguments:missionReview})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_task_reconciliation_decide',arguments:{...missionReview,action_id:'mission-decision-a',
      resolves_action_id:'mission-review-a',expected_open_digest:'d'.repeat(64),decision:'confirmed_not_applied'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'memory_erase_preview',arguments:{mission_id:'mission-a'}})
    await bridge.inspectAgentRuntimeTool?.({tool:'memory_erase_confirm',arguments:{mission_id:'mission-a',challenge:'x'.repeat(32)}})
    const redriveBase={mission_id:'mission-a',task_id:'task-a',task_attempt_id:'11111111-1111-4111-8111-111111111111',task_generation:2,
      plan_hash:'a'.repeat(64),expected_sequence:7,expected_call_set_digest:'b'.repeat(64),nodes:[{id:'task-a',prompt:'original task'}],
      reason:'verified pre-effect',evidence_kind:'provider_receipt',evidence_digest:'c'.repeat(64)}
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_task_reconciliation_redrive',arguments:{...redriveBase,action_id:'retry-a',
      resolves_terminal_action_id:'decision-a',expected_terminal_digest:'d'.repeat(64)}})
    await bridge.inspectAgentRuntimeTool?.({tool:'mission_task_dlq_redrive',arguments:{...redriveBase,action_id:'dlq-a',expected_task_digest:'e'.repeat(64)}})
    expect(calls[0]).toEqual({url:'http://127.0.0.1:43210/v1/runtime/inspect',body:{tool:'cost_estimate',arguments:{tool:'delegate',prompt:'local estimate'}}})
    expect(calls[1].body).toEqual({tool:'handoff_export',arguments:{project_id:'project-a',mission_id:'mission-a'}})
    expect(calls[2].body).toEqual({tool:'playbook_get',arguments:{name:'audit_project',arguments:{goal:'inspect'}}})
    expect(calls[3].body).toEqual({tool:'account_status',arguments:{refresh:false}})
    expect(calls[4].body).toEqual({tool:'mission_pause',arguments:{job_id:'job-runtime-2',lease_token:'fixture-lease'}})
    expect(calls[5].body).toEqual({tool:'mission_cancel',arguments:{job_id:'job-runtime-1',lease_token:'fixture-lease'}})
    expect(calls[6].body).toEqual({tool:'mission_claim',arguments:{mission_id:'mission-a',identity:'codex',lease_ms:300000}})
    expect(calls[7].body).toEqual({tool:'mission_release',arguments:{mission_id:'mission-a',token:'fixture-lease'}})
    expect(calls[8].body).toEqual({tool:'mission_staged_proposals',arguments:{mission_id:'mission-a'}})
    expect(calls[9].body).toEqual({tool:'mission_staged_proposal_read',arguments:{mission_id:'mission-a',task_id:'task-a',path:'src/a.ts',part:'proposal'}})
    expect(calls[10].body).toEqual({tool:'budget_reservations_list',arguments:{limit:25,offset:10}})
    expect(calls[11].body).toEqual({tool:'mission_task_reconciliation_preview',arguments:reconciliation})
    expect(calls[12].body).toEqual({tool:'mission_task_dlq_redrive_preview',arguments:{...reconciliation,nodes:[{id:'task-a',prompt:'review'}]}})
    expect(calls[13].body).toEqual({tool:'memory_checkpoint',arguments:checkpoint})
    expect(calls[14].body).toEqual({tool:'budget_system_reservations_list',arguments:{limit:10,offset:5}})
    expect(calls[15].body).toEqual({tool:'budget_system_reconcile',arguments:{action_id:'review-a',...systemReview}})
    expect(calls[16].body).toEqual({tool:'budget_system_reconcile_decide',arguments:{action_id:'decision-a',resolves_action_id:'review-a',...systemReview,expected_open_digest:'c'.repeat(64),decision:'confirmed_not_applied'}})
    expect(calls[17].body).toEqual({tool:'mission_task_reconciliation_open',arguments:missionReview})
    expect(calls[18].body).toEqual({tool:'mission_task_reconciliation_decide',arguments:{...missionReview,action_id:'mission-decision-a',resolves_action_id:'mission-review-a',expected_open_digest:'d'.repeat(64),decision:'confirmed_not_applied'}})
    expect(calls[19].body).toEqual({tool:'memory_erase_preview',arguments:{mission_id:'mission-a'}})
    expect(calls[20].body).toEqual({tool:'memory_erase_confirm',arguments:{mission_id:'mission-a',challenge:'x'.repeat(32)}})
    expect(calls[21].body).toEqual({tool:'mission_task_reconciliation_redrive',arguments:{...redriveBase,action_id:'retry-a',resolves_terminal_action_id:'decision-a',expected_terminal_digest:'d'.repeat(64)}})
    expect(calls[22].body).toEqual({tool:'mission_task_dlq_redrive',arguments:{...redriveBase,action_id:'dlq-a',expected_task_digest:'e'.repeat(64)}})
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'mission_task_dlq_redrive',arguments:{...redriveBase,action_id:'dlq-a',expected_task_digest:'invalid'}})).toThrow('invalid Parallax mission redrive request')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'memory_erase_confirm',arguments:{mission_id:'mission-a',challenge:'short'}})).toThrow('invalid Parallax memory erasure challenge')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'mission_task_reconciliation_preview',arguments:{...reconciliation,project_id:'other'}})).toThrow('invalid Parallax runtime inspection arguments')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'memory_checkpoint',arguments:{mission_id:'../outside'}})).toThrow('invalid Parallax runtime mission request')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'delegate' as never,arguments:{prompt:'x'}})).toThrow('invalid Parallax runtime inspection request')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'cost_estimate',arguments:{prompt:'x',workspace:'C:\\private'}})).toThrow('invalid Parallax runtime inspection arguments')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'account_status',arguments:{refresh:true,workspace:'C:\\private'}})).toThrow('invalid Parallax runtime inspection arguments')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'mission_cancel',arguments:{job_id:'job-runtime-1',workspace:'C:\\private'}})).toThrow('invalid Parallax runtime inspection arguments')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'mission_pause',arguments:{job_id:'job-runtime-2',workspace:'C:\\private'}})).toThrow('invalid Parallax runtime inspection arguments')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'mission_claim',arguments:{mission_id:'mission-a',identity:'codex',workspace:'C:\\private'}})).toThrow('invalid Parallax runtime inspection arguments')
    expect(()=>bridge.inspectAgentRuntimeTool?.({tool:'mission_staged_proposal_read',arguments:{mission_id:'mission-a',task_id:'task-a',path:'../secret',part:'proposal'}})).toThrow('invalid Parallax staged proposal file request')
  })
})
