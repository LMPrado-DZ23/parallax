import { describe, expect, it, vi } from 'vitest'
import { adaptOriginalCliMission, runOriginalCliMission, runRegisteredOriginalCliMission } from './dz23-original-cli-mission'
import { dirname } from 'node:path'
import { originalMissionDispatchPolicySchema } from '../shared/original-mission-policy'
import { runConsentedCliMissionReview } from './cli-review-consent'

const projectId=`parallax-${'1'.repeat(32)}`
const policy={kind:'cli_review',projectId,cliId:'local-cli'}
function original(patch=false) {
  return {project_id:projectId,mission_id:'mission-1',goal:'Review changes',acceptance_criteria:['Check tests'],
    idempotency_key:'original-key-1',plan:{nodes:[patch
      ? {id:'cli-patch',role:'worker',task_type:'code',executor:'cli',cli_id:'local-cli',prompt:'Propose a diff',max_attempts:1}
      : {id:'cli-review',role:'reviewer',task_type:'review',executor:'cli',cli_id:'local-cli',prompt:'Review supplied text',max_attempts:1}]}}
}
type Options=Omit<Parameters<typeof runConsentedCliMissionReview>[0],'request'>
function desktop() {
  const executeTool=vi.fn(async()=>({ok:true,value:{status:'started'} as Record<string,unknown>}))
  const confirm=vi.fn(async()=>true)
  const scan=vi.fn(async()=>[{id:'local-cli',name:'Local CLI',usable:true,version:'1',path:'local'}])
  const options={host:{hasCliExecutorInjection:()=>true,listTools:()=>[{name:'cli_mission_review_start'},{name:'cli_mission_patch_start'}],executeTool},
    cliAgents:{scan},workspace:{projectId,displayName:'Project',path:'unused'},grantId:'grant',confirm,isWorkspaceCurrent:()=>true} as unknown as Options
  return {options,executeTool,confirm,scan}
}

describe('original native CLI mapping',()=>{
  it('binds the registered project to the selected runtime workspace and returns only a safe receipt',async()=>{
    const {options,executeTool}=desktop()
    const runtimeId='parallax_0123456789abcdef01234567'
    executeTool.mockResolvedValueOnce({ok:true,value:{status:'queued',project_id:runtimeId,mission_id:'mission-1',
      job_id:`job-${'a'.repeat(8)}-${'a'.repeat(4)}-${'a'.repeat(4)}-${'a'.repeat(4)}-${'a'.repeat(12)}`,lease_token:'private'}})
    const result=await runRegisteredOriginalCliMission(original(),policy,{...options,
      workspace:{...options.workspace,projectId:runtimeId,path:process.cwd()},resolveProject:async()=>({project_id:projectId,path:process.cwd()})})
    expect(result).toMatchObject({status:'started',project_id:projectId,mission_id:'mission-1',job_status:'queued'})
    expect(result).not.toHaveProperty('lease_token')
    expect(executeTool).toHaveBeenCalledWith('cli_mission_review_start',expect.objectContaining({project_id:runtimeId}),'grant')
    expect(originalMissionDispatchPolicySchema.safeParse(policy).success).toBe(true)
  })
  it.each(['path','identity','cancelled','workspace'] as const)('blocks %s before native dispatch',async(reason)=>{
    const {options,executeTool,confirm}=desktop()
    const controller=new AbortController()
    if(reason==='cancelled') controller.abort()
    await expect(runRegisteredOriginalCliMission(original(),policy,{...options,signal:controller.signal,
      workspace:{...options.workspace,path:process.cwd()},isWorkspaceCurrent:()=>reason!=='workspace',
      resolveProject:async()=>({project_id:reason==='identity'?'other':projectId,path:reason==='path'?dirname(process.cwd()):process.cwd()})
    })).rejects.toThrow()
    expect(executeTool).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })
  it.each([false,true])('uses the native consented tool for patch=%s',async(patch)=>{
    const {options,executeTool,confirm}=desktop()
    const result=await runOriginalCliMission(original(patch),{...policy,kind:patch?'cli_patch':'cli_review'},options)
    expect(result.ok).toBe(true)
    expect(confirm).toHaveBeenCalledOnce()
    expect(executeTool).toHaveBeenCalledExactlyOnceWith(patch?'cli_mission_patch_start':'cli_mission_review_start',
      expect.objectContaining({project_id:projectId,mission_id:'mission-1',cli_id:'local-cli',idempotency_key:'original-key-1',
        prompt:patch?'Propose a diff':'Review supplied text'}),'grant')
  })
  it('does not dispatch if owner declines or workspace changes',async()=>{
    const {options,executeTool,confirm}=desktop()
    confirm.mockResolvedValueOnce(false)
    await runOriginalCliMission(original(),policy,options)
    expect(executeTool).not.toHaveBeenCalled()
    await expect(runOriginalCliMission(original(),policy,{...options,isWorkspaceCurrent:()=>false})).rejects.toThrow()
    expect(executeTool).not.toHaveBeenCalled()
  })
  it('does not dispatch an unavailable CLI',async()=>{
    const {options,executeTool,scan}=desktop()
    scan.mockResolvedValue([{id:'local-cli',name:'Local CLI',usable:false,version:'1',path:'local'}])
    await expect(runOriginalCliMission(original(),policy,options)).rejects.toThrow()
    expect(executeTool).not.toHaveBeenCalled()
  })
  it.each(['acp','other-cli','role','dependency','retry','schema','resume','lease','routing','iterations','multi','project','kind'] as const)(
    'rejects incompatible %s',async(kind)=>{
      const input=structuredClone(original()) as unknown as Record<string,unknown>
      const nodes=(input.plan as {nodes:Array<Record<string,unknown>>}).nodes
      const selected={...policy}
      switch(kind) {
        case 'acp': nodes[0].executor='acp'; break
        case 'other-cli': nodes[0].cli_id='other'; break
        case 'role': nodes[0].role='worker'; break
        case 'dependency': nodes[0].depends_on=['missing']; break
        case 'retry': nodes[0].max_attempts=2; break
        case 'schema': nodes[0].output_schema={type:'object'}; break
        case 'resume': input.resume_plan=true; break
        case 'lease': input.lease_token='external'; break
        case 'routing': input.routing_strategy='first'; break
        case 'iterations': input.max_iterations=1; break
        case 'multi': nodes.push({...nodes[0],id:'extra'}); break
        case 'project': selected.projectId=`parallax-${'2'.repeat(32)}`; break
        case 'kind': selected.kind='cli_patch'; break
      }
      const {options,executeTool,confirm}=desktop()
      await expect(runOriginalCliMission(input,selected,options)).rejects.toThrow()
      expect(executeTool).not.toHaveBeenCalled()
      expect(confirm).not.toHaveBeenCalled()
    })
  it('rejects a workspace mismatch before consent',async()=>{
    const {options,confirm}=desktop()
    await expect(runOriginalCliMission(original(),policy,{...options,workspace:{...options.workspace,projectId:'other'}})).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
  })
  it('preserves a text-only patch proposal contract',()=>{
    expect(adaptOriginalCliMission(original(true),{...policy,kind:'cli_patch'})).toMatchObject({kind:'cli_patch',
      request:{prompt:'Propose a diff',cli_id:'local-cli'}})
  })
})
