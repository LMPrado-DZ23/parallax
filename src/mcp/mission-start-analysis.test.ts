import { describe, expect, it } from 'vitest'
import { analyzeOriginalMissionStart, originalMissionStartSchema } from './mission-start-analysis'

describe('original mission_start analysis', () => {
  it('reports explicit execution and fencing gaps without dispatch', () => {
    const input = originalMissionStartSchema.parse({
      project_id:'project', mission_id:'mission', goal:'Review', resume_plan:true,
      idempotency_key:'request-123', lease_token:'private-lease',
      plan:{nodes:[{id:'review',prompt:'Review',role:'reviewer',executor:'cli',cli_id:'codex'}]},
    })
    const result = analyzeOriginalMissionStart(input)
    expect(result).toMatchObject({contract_valid:true,executable:false,execution_performed:false,node_count:1})
    expect(result.blockers).toContain('cli_id_requires_verified_local_profile_and_native_consent')
    expect(result.blockers).toContain('original_lease_resume_semantics_not_mapped')
    expect(result.blockers).toContain('original_idempotency_requires_identical_request_and_policy')
    expect(JSON.stringify(result)).not.toContain('private-lease')
  })
  it('detects cycles, missing dependencies and invalid CLI selection', () => {
    const input = originalMissionStartSchema.parse({goal:'Test',plan:{nodes:[
      {id:'a',prompt:'A',depends_on:['b'],executor:'cli',role:'security',cli_id:'codex'},
      {id:'b',prompt:'B',depends_on:['a','missing']},
    ]}})
    const result = analyzeOriginalMissionStart(input)
    expect(result.contract_valid).toBe(false)
    expect(result.issues).toEqual(expect.arrayContaining(['dependency_cycle','invalid_dependency:b','invalid_cli_selection:a']))
  })
  it('rejects unsafe CLI identifiers and unknown execution fields', () => {
    expect(originalMissionStartSchema.safeParse({goal:'Test',plan:{nodes:[{id:'a',prompt:'A',executor:'cli',cli_id:'--unsafe'}]}}).success).toBe(false)
    expect(originalMissionStartSchema.safeParse({goal:'Test',command:'anything'}).success).toBe(false)
  })
  it('does not treat an omitted plan as an executable mission', () => {
    const result = analyzeOriginalMissionStart(originalMissionStartSchema.parse({goal:'Run swarm'}))
    expect(result.blockers).toContain('swarm_loop_not_equivalent_to_acp_or_provider_mission')
    expect(result.executable).toBe(false)
  })

  it('distinguishes a bounded provider DAG from unsupported swarm options', () => {
    const input = originalMissionStartSchema.parse({project_id:'project',mission_id:'mission',goal:'Review',
      plan:{nodes:[{id:'work',role:'architect',prompt:'Design'},
        {id:'review',role:'reviewer',prompt:'Review',depends_on:['work'],output_schema:{type:'boolean'}}]}})
    const result = analyzeOriginalMissionStart(input)
    expect(result.blockers).toEqual(['registered_project_and_explicit_provider_policy_required', 'native_owner_consent_required',
      'delegate_requires_explicit_provider_targets_and_budget'])
    expect(result.executable).toBe(false)
    expect(analyzeOriginalMissionStart({...input,routing_strategy:'cost_optimized'}).blockers).toContain('swarm_routing_options_not_mapped')
  })
})
