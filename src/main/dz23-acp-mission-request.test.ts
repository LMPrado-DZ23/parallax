import {describe,expect,it} from 'vitest'
import {deriveDz23McpAcpMissionId,validateDz23AcpMissionStartRequest} from './dz23-acp-mission-request'

const request = () => ({project_id:`parallax-${'a'.repeat(32)}`,goal:'Implement an isolated local change',acceptance_criteria:['Tests pass'],
  executor_profile_id:`parallax-acp-${'1'.repeat(32)}`,reviewer_profile_id:`parallax-acp-${'2'.repeat(32)}`})

describe('validateDz23AcpMissionStartRequest',()=>{
  it('binds the executor specialty to the plan and retry identity',()=>{
    const payload={...request(),task_type:'security'}
    const result=validateDz23AcpMissionStartRequest(payload,'mission-123')
    expect(result.mission.plan.nodes[0]).toMatchObject({task_type:'security',role:'worker'})
    expect(result.mission.plan.nodes[1]).toMatchObject({task_type:'review',role:'reviewer'})
    const id='8ac2a930-9b4a-4e74-994b-300f376982eb'
    expect(deriveDz23McpAcpMissionId(id,payload)).not.toBe(deriveDz23McpAcpMissionId(id,request()))
    expect(deriveDz23McpAcpMissionId(id,{...request(),task_type:'code'})).toBe(deriveDz23McpAcpMissionId(id,request()))
    expect(()=>validateDz23AcpMissionStartRequest({...request(),task_type:'review'},'mission-123')).toThrow()
    expect(()=>validateDz23AcpMissionStartRequest({...request(),task_type:'unknown'},'mission-123')).toThrow()
  })
  it('derives a stable, content-bound mission ID for MCP retries',()=>{
    const payload=request()
    const requestId='8ac2a930-9b4a-4e74-994b-300f376982eb'
    const first=deriveDz23McpAcpMissionId(requestId,payload)
    expect(first).toMatch(/^mcp-[a-f0-9]{32}$/)
    expect(deriveDz23McpAcpMissionId(requestId,{...payload,goal:`  ${payload.goal}  `})).toBe(first)
    expect(deriveDz23McpAcpMissionId(requestId,{...payload,acceptance_criteria:['Different outcome']})).not.toBe(first)
    expect(()=>deriveDz23McpAcpMissionId('invalid',payload)).toThrow(/request identity/)
  })

  it('creates a staged executor and independent read-only ACP reviewer plan',()=>{
    const result=validateDz23AcpMissionStartRequest(request(),'mission-123')
    expect(result.routingMode).toBe('manual')
    expect(result.profileIds).toEqual({executor:request().executor_profile_id,reviewer:request().reviewer_profile_id})
    expect(result.mission).toMatchObject({project_id:request().project_id,mission_id:'mission-123',max_iterations:1,acceptance_criteria:['Tests pass']})
    expect(result.mission.plan.nodes).toEqual([
      expect.objectContaining({id:'execute',executor:'acp',role:'worker',acp_policy:'STAGED_EXECUTION',depends_on:[],max_attempts:1}),
      expect.objectContaining({id:'review',executor:'acp',role:'reviewer',acp_policy:'READ_ONLY_REVIEW',depends_on:['execute'],max_attempts:1}),
    ])
  })

  it('accepts a bounded adaptive candidate pool without renderer-selected runtime profiles',()=>{
    const candidate_profile_ids=[request().executor_profile_id,request().reviewer_profile_id]
    const payload={project_id:request().project_id,goal:request().goal,routing_mode:'adaptive',candidate_profile_ids}
    const result=validateDz23AcpMissionStartRequest(payload,'mission-123')
    expect(result.routingMode).toBe('adaptive')
    expect(result.candidateProfileIds).toEqual(candidate_profile_ids)
    expect(result.profileIds).toBeUndefined()
    expect(deriveDz23McpAcpMissionId('8ac2a930-9b4a-4e74-994b-300f376982eb',payload)).toBe(
      deriveDz23McpAcpMissionId('8ac2a930-9b4a-4e74-994b-300f376982eb',{...payload,candidate_profile_ids:[...candidate_profile_ids].reverse()}))
  })

  it.each([
    [{...request(),routing_mode:'adaptive',candidate_profile_ids:[request().executor_profile_id]},'2-64'],
    [{...request(),routing_mode:'adaptive',candidate_profile_ids:[request().executor_profile_id,request().executor_profile_id]},'unique'],
    [{project_id:request().project_id,goal:request().goal,routing_mode:'adaptive',candidate_profile_ids:[request().executor_profile_id,request().reviewer_profile_id],executor_profile_id:request().executor_profile_id},'no manual'],
  ])('rejects incomplete or ambiguous adaptive route requests', (payload, expected)=>{
    expect(()=>validateDz23AcpMissionStartRequest(payload,'mission-123')).toThrow(expected)
  })

  it.each([
    [{...request(),reviewer_profile_id:request().executor_profile_id},'distinct'],
    [{...request(),extra:'renderer command'},'Invalid ACP'],
    [{...request(),executor_profile_id:'../../docker'},'Invalid ACP'],
    [{...request(),project_id:'other-project'},'Invalid ACP'],
    [{...request(),goal:'  '},'Invalid ACP'],
    [{...request(),acceptance_criteria:Array.from({length:11},()=> 'criterion')},'bounded'],
  ])('refuses malformed, duplicate or extended task capabilities', (payload, expected)=>{
    expect(()=>validateDz23AcpMissionStartRequest(payload,'mission-123')).toThrow(expected)
  })
})
