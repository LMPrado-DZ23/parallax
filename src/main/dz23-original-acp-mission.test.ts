import { describe, expect, it, vi } from 'vitest'
import { validateDz23AcpMissionStartRequest } from './dz23-acp-mission-request'
import { adaptOriginalAcpMission, runOriginalAcpMission } from './dz23-original-acp-mission'
import { originalMissionDispatchPolicySchema } from '../shared/original-mission-policy'

const project = `parallax-${'1'.repeat(32)}`
const policy = {projectId:project,executorProfileId:`parallax-acp-${'2'.repeat(32)}`,reviewerProfileId:`parallax-acp-${'3'.repeat(32)}`}

function fixture() {
  const native = {project_id:project,goal:'Improve the parser',task_type:'code' as const,
    acceptance_criteria:['Tests pass'],routing_mode:'manual' as const,
    executor_profile_id:policy.executorProfileId,reviewer_profile_id:policy.reviewerProfileId}
  const plan = validateDz23AcpMissionStartRequest(native,'mission-1').mission.plan
  // The original contract has no acp_policy field. The native route supplies it.
  const nodes = plan.nodes.map(({id,title,role,task_type,executor,prompt,depends_on,max_attempts}) =>
    ({id,title,role,task_type,executor,prompt,depends_on,max_attempts}))
  return {native,original:{project_id:project,mission_id:'mission-1',goal:native.goal,
    acceptance_criteria:native.acceptance_criteria,roles:['reviewer'],routing_strategy:'first',max_iterations:1,plan:{nodes}}}
}

describe('original ACP mission mapping',()=>{
  it('uses native defaults for omitted task types',()=>{
    const {original}=fixture()
    const nodes=original.plan.nodes.map(({task_type:_type,...node})=>node)
    expect(adaptOriginalAcpMission({...original,plan:{nodes}},policy).request.task_type).toBe('code')
  })
  it('dispatches only the native request with the original identity',async()=>{
    const {native,original}=fixture()
    const start=vi.fn(async()=>({status:'started'}))
    expect(await runOriginalAcpMission(original,policy,start)).toEqual({status:'started'})
    expect(start).toHaveBeenCalledExactlyOnceWith(native,'mission-1')
    expect(adaptOriginalAcpMission(original,policy).request).toEqual(native)
  })
  it.each(['cli','prompt','dependency','schema','retry','role','profile','project','resume','lease','routing','iterations','missing'] as const)(
    'rejects incompatible %s before dispatch',async(kind)=>{
      const {original}=fixture()
      const changed:Record<string,unknown> = structuredClone(original)
      const nodes=changed.plan as {nodes:Array<Record<string,unknown>>}
      const selected={...policy}
      switch(kind) {
        case 'cli': nodes.nodes[0].executor='cli'; nodes.nodes[0].cli_id='local'; break
        case 'prompt': nodes.nodes[0].prompt='Different instructions'; break
        case 'dependency': nodes.nodes[1].depends_on=[]; break
        case 'schema': nodes.nodes[0].output_schema={type:'object'}; break
        case 'retry': nodes.nodes[0].max_attempts=2; break
        case 'role': nodes.nodes[0].role='security'; break
        case 'profile': selected.reviewerProfileId=selected.executorProfileId; break
        case 'project': selected.projectId=`parallax-${'4'.repeat(32)}`; break
        case 'resume': changed.resume_plan=true; break
        case 'lease': changed.lease_token='lease'; break
        case 'routing': changed.routing_strategy='round_robin'; break
        case 'iterations': changed.max_iterations=3; break
        case 'missing': delete changed.plan; break
      }
      const start=vi.fn(async()=>true)
      await expect(runOriginalAcpMission(changed,selected,start)).rejects.toThrow()
      expect(start).not.toHaveBeenCalled()
    })
  it('forwards the original idempotency key to the durable native route',async()=>{
    const {original}=fixture()
    const start=vi.fn(async (_request:unknown,_missionId:string,_key?:string)=>({status:'started'}))
    await runOriginalAcpMission({...original,idempotency_key:'original-key-1'},policy,start)
    expect(start).toHaveBeenCalledExactlyOnceWith(expect.any(Object),'mission-1','original-key-1')
  })
  it('preserves the authorized adaptive candidate pool for native routing',async()=>{
    const {original}=fixture()
    const ids=[policy.executorProfileId,policy.reviewerProfileId,`parallax-acp-${'4'.repeat(32)}`]
    const adaptive={kind:'acp_adaptive',candidateProfileIds:ids}
    expect(originalMissionDispatchPolicySchema.safeParse(adaptive).success).toBe(true)
    expect(originalMissionDispatchPolicySchema.safeParse({...adaptive,candidateProfileIds:[ids[0],ids[0]]}).success).toBe(false)
    const start=vi.fn(async()=>({status:'started'}))
    await runOriginalAcpMission(original,{projectId:project,candidateProfileIds:ids},start)
    expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      routing_mode:'adaptive',candidate_profile_ids:ids
    }),'mission-1')
    expect(start).not.toHaveBeenCalledWith(expect.objectContaining({executor_profile_id:expect.anything()}),'mission-1')
  })
  it('keeps ACP and provider policies separate',()=>{
    expect(originalMissionDispatchPolicySchema.safeParse({kind:'acp',executorProfileId:policy.executorProfileId,
      reviewerProfileId:policy.reviewerProfileId}).success).toBe(true)
    expect(originalMissionDispatchPolicySchema.safeParse({kind:'acp',executorProfileId:policy.executorProfileId,
      reviewerProfileId:policy.executorProfileId}).success).toBe(false)
  })
})
