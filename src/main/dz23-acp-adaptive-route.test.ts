import {describe, expect, it} from 'vitest'
import {selectAcpAdaptiveMissionRoutes, type AcpAdaptiveCandidateInput} from './dz23-acp-adaptive-route'

const candidates = (): AcpAdaptiveCandidateInput[] => [
  {profileId:`parallax-acp-${'1'.repeat(32)}`,declaredVendor:'Vendor A',declaredModel:'Model A',
    capabilities:['code'],supportedComplexity:[1,2,3,4],costSource:'operator_declared',usdPerDispatch:0.02,
    evidenceReference:'owner-declared:a',validUntil:'2099-01-01T00:00:00.000Z',available:true},
  {profileId:`parallax-acp-${'2'.repeat(32)}`,declaredVendor:'Vendor B',declaredModel:'Model B',
    capabilities:['review'],supportedComplexity:[1,2,3,4],costSource:'operator_declared',usdPerDispatch:0.03,
    evidenceReference:'owner-declared:b',validUntil:'2099-01-01T00:00:00.000Z',available:true},
]

type TestPlan = {nodes: readonly {depends_on: readonly string[]; title?: string; prompt?: string; role?: string; task_type?: string; output_schema?: unknown}[]}
const defaultPlan: TestPlan = {nodes:[{role:'worker',depends_on:[]},{role:'reviewer',depends_on:['execute']}]}
const route = (goal: string, pool = candidates(), acceptanceCriteria = ['Tests pass'], plan: TestPlan = defaultPlan) =>
  selectAcpAdaptiveMissionRoutes({candidates:pool,goal,acceptanceCriteria,plan:{nodes:plan.nodes.map(node=>
    node.role==='worker' && !node.task_type ? {...node,task_type:'code'} : node)}})

describe('selectAcpAdaptiveMissionRoutes',()=>{
  it('never revives an ambiguous profile as an escalation after role filtering', () => {
    const [primary, reviewer] = candidates()
    const duplicate = {...primary, profileId:`parallax-acp-${'3'.repeat(32)}`, declaredVendor:'C', declaredModel:'C'}
    const pool = [
      {...primary, supportedComplexity:[2] as const},
      {...reviewer, supportedComplexity:[2] as const},
      {...duplicate, supportedComplexity:[1] as const, evidenceReference:'ambiguous-first'},
      {...duplicate, supportedComplexity:[2,3] as const, evidenceReference:'ambiguous-second'},
    ]
    const result = route('Local task', pool)
    expect(result.executor.profileId).toBe(primary.profileId)
    expect(result.reviewer.profileId).toBe(reviewer.profileId)
    expect(result.escalation).toBeUndefined()
    expect(route('Local task', [...pool].reverse())).toEqual(result)
  })

  it('includes all tasks and structured corrections in the declared cost ceiling',()=>{
    const pool=candidates().map(candidate=>({...candidate,usdPerDispatch:0.03}))
    const plan:TestPlan={nodes:[{role:'worker',depends_on:[],output_schema:{type:'object'}},
      {role:'reviewer',depends_on:['execute'],output_schema:{type:'object'}}]}
    expect(()=>route('Local task',pool,['Done'],plan)).toThrow(/mission cost ceiling/)
    const cheaper=pool.map(candidate=>({...candidate,usdPerDispatch:0.02}))
    expect(route('Local task',cheaper,['Done'],plan).declaredMaximumMissionCostUsd).toBe(0.08)
  })

  it('accounts for every executor and reviewer in a multi-task plan',()=>{
    const pool=candidates().map(candidate=>({...candidate,usdPerDispatch:0.03}))
    const plan:TestPlan={nodes:[{role:'worker',depends_on:[]},{role:'worker',depends_on:[]},
      {role:'reviewer',depends_on:['one','two']},{role:'reviewer',depends_on:['one','two']}]}
    expect(()=>route('Local task',pool,['Done'],plan)).toThrow(/mission cost ceiling/)
  })
  it('keeps a feasible fallback when the cheapest fallback is the only independent reviewer',()=>{
    const pool: AcpAdaptiveCandidateInput[] = [
      {profileId:`parallax-acp-${'1'.repeat(32)}`,declaredVendor:'A',declaredModel:'small',capabilities:['code'],supportedComplexity:[2],costSource:'operator_declared',usdPerDispatch:0.01,evidenceReference:'a',validUntil:'2099-01-01T00:00:00.000Z',available:true},
      {profileId:`parallax-acp-${'2'.repeat(32)}`,declaredVendor:'B',declaredModel:'review',capabilities:['code','review'],supportedComplexity:[2,3],costSource:'operator_declared',usdPerDispatch:0.02,evidenceReference:'b',validUntil:'2099-01-01T00:00:00.000Z',available:true},
      {profileId:`parallax-acp-${'3'.repeat(32)}`,declaredVendor:'C',declaredModel:'large',capabilities:['code'],supportedComplexity:[2,3,4],costSource:'operator_declared',usdPerDispatch:0.03,evidenceReference:'c',validUntil:'2099-01-01T00:00:00.000Z',available:true},
    ]
    const result=route('Local task',pool)
    expect(result.executor.profileId).toBe(pool[0].profileId)
    expect(result.escalation?.profileId).toBe(pool[2].profileId)
    expect(result.reviewer.profileId).toBe(pool[1].profileId)
    expect(route('Local task',[...pool].reverse())).toEqual(result)
  })
  it('selects the declared specialty and requires a separate reviewer',()=>{
    const pool=candidates()
    pool[0]={...pool[0]!,capabilities:['security']}
    const result=selectAcpAdaptiveMissionRoutes({candidates:pool,goal:'Inspect access control',acceptanceCriteria:['Report findings'],
      plan:{nodes:[{role:'worker',task_type:'security',depends_on:[]},{role:'reviewer',task_type:'review',depends_on:['execute']}]}})
    expect(result.executor.profileId).toBe(pool[0].profileId)
    expect(result.reviewer.profileId).toBe(pool[1].profileId)
    expect(()=>route('Local task',pool)).toThrow(/No eligible ACP executor/)
  })
  it('reserves the only eligible reviewer even when that profile is the cheapest executor',()=>{
    const pool=candidates()
    pool[0]={...pool[0]!,capabilities:['code','review'],usdPerDispatch:0.01}
    pool[1]={...pool[1]!,capabilities:['code'],usdPerDispatch:0.04}
    const result=route('Local task',pool)
    expect(result.executor.profileId).toBe(pool[1].profileId)
    expect(result.reviewer.profileId).toBe(pool[0].profileId)
    expect(route('Local task',[...pool].reverse())).toEqual(result)
  })

  it('rejects a pair whose combined declared cost exceeds the ceiling',()=>{
    const pool=candidates().map(candidate=>({...candidate,capabilities:['code','review'],usdPerDispatch:0.06}))
    expect(()=>route('Local task',pool)).toThrow(/within the mission cost ceiling/)
  })

  it('routes a simple task to a capable executor and separate declared reviewer',()=>{
    const result=route('Make a small local change')
    expect(result.executor.profileId).toBe(candidates()[0].profileId)
    expect(result.reviewer.profileId).toBe(candidates()[1].profileId)
    expect(result.executor.complexity).toBe(2)
    expect(result.reviewer.complexity).toBe(2)
    expect(result.reviewerIndependence).toBe('declared_distinct_only')
    expect(result.executor.costSource).toBe('operator_declared')
    expect(result.executor.signals).toEqual({steps:2,constraints:1,dependencies:1})
    expect(result.executor.unknownSignals).toEqual(['toolCalls','filesTouched','ambiguity','priorFailures'])
  })

  it('does not derive structural complexity counts from free-form mission text',()=>{
    const texts = [
      'Check behavior',
      `Check behavior; edit ${Array.from({length:20},(_,index)=>`src/file-${index}.ts`).join(', ')}; run, build, test, inspect`,
      'Perhaps unclear; preserve all constraints; inspect, configure, compile and execute as needed',
    ]
    const results=texts.map(goal=>route(goal,candidates(),['Tests pass']).executor)
    expect(results.map(item=>item.signals)).toEqual(Array(3).fill({steps:2,constraints:1,dependencies:1}))
    expect(results.map(item=>item.score)).toEqual([5,5,5])
    expect(results.map(item=>item.unknownSignals)).toEqual(Array(3).fill(['toolCalls','filesTouched','ambiguity','priorFailures']))
  })

  it('changes counts only when validated plan structure or acceptance criteria change',()=>{
    const base=route('Check behavior').executor
    expect(()=>route('Check behavior',candidates(),['Tests pass'],{nodes:[{role:'worker',depends_on:[]}]})).toThrow(/reviewer/)
    const threeNodesSameDependencies=route('Check behavior',candidates(),['Tests pass'],
      {nodes:[{role:'worker',depends_on:[]},{role:'reviewer',depends_on:['execute']},{role:'worker',depends_on:[]}]}).executor
    const twoCriteria=route('Check behavior',candidates(),['Tests pass','No regression'],defaultPlan).executor
    const noDependency=route('Check behavior',candidates(),['Tests pass'],{nodes:[{role:'worker',depends_on:[]},{role:'reviewer',depends_on:[]}]}).executor
    expect(base.signals).toEqual({steps:2,constraints:1,dependencies:1})
    expect(threeNodesSameDependencies.signals).toEqual({steps:3,constraints:1,dependencies:1})
    expect(twoCriteria.signals).toEqual({steps:2,constraints:2,dependencies:1})
    expect(noDependency.signals).toEqual({steps:2,constraints:1,dependencies:0})
    expect(base.unknownSignals).toEqual(twoCriteria.unknownSignals)
  })

  it('routes high-risk work only when the selected candidates declare level four',()=>{
    const profileCandidates=candidates().map(candidate=>({...candidate,supportedComplexity:[1,2,3] as const}))
    expect(()=>route('Migrate and delete sensitive customer data in production',profileCandidates,
      ['The database migration and deletion are irreversible']))
      .toThrow(/No eligible ACP executor/i)
  })

  it.each(['worker','reviewer'] as const)('includes the %s node prompt in risk classification', role=>{
    const plan:TestPlan={nodes:[
      {role:'worker',depends_on:[],prompt:role==='worker'?'Excluir dados de clientes':'Inspect files'},
      {role:'reviewer',depends_on:['execute'],prompt:role==='reviewer'?'Excluir dados de clientes':'Review results'},
    ]}
    const limited=candidates().map(candidate=>({...candidate,supportedComplexity:[1,2,3] as const}))
    expect(()=>route('Local task',limited,['Done'],plan)).toThrow(/No eligible ACP executor/)
    const result=route('Local task',candidates(),['Done'],plan)
    expect(result.executor.complexity).toBe(4)
    expect(result.executor.highRiskSignals).toContain('destructive_data_change')
    expect(result.reviewer.complexity).toBe(4)
    expect(result.executor.signals).toEqual({steps:2,constraints:1,dependencies:1})
  })

  it('rejects malformed node text and treats truncated risk text conservatively',()=>{
    const input={candidates:candidates(),goal:'Local task',acceptanceCriteria:['Done'],
      plan:{nodes:[{role:'worker',prompt:42,depends_on:[]},{role:'reviewer',depends_on:['execute']}]}}
    expect(()=>selectAcpAdaptiveMissionRoutes(input)).toThrow(/Invalid adaptive ACP/)
    const result=route('Local task',candidates(),['Done'],{nodes:[
      {role:'worker',prompt:'x'.repeat(31_799),depends_on:[]},{role:'reviewer',depends_on:['execute']},
    ]})
    expect(result.executor.complexity).toBe(4)
    expect(result.executor.unknownSignals).toContain('unrecognizedHighRiskSignals')
  })

  it('fails closed on unavailable or over-ceiling profiles and does not infer unknown cost',()=>{
    const profileCandidates=candidates().map(candidate=>({...candidate,available:false}))
    expect(()=>route('Local task',profileCandidates,['Done'])).toThrow(/No eligible ACP executor/i)
    const expensive=candidates().map(candidate=>({...candidate,usdPerDispatch:0.11}))
    expect(()=>route('Local task',expensive,['Done'])).toThrow(/No eligible ACP executor/i)
  })

  it('fails closed when cost evidence for the executor or reviewer has expired',()=>{
    const pool=candidates()
    const expiredExecutor=pool.map(candidate=>candidate.profileId===pool[0].profileId
      ? {...candidate,validUntil:'2000-01-01T00:00:00.000Z'} : candidate)
    expect(()=>route('Local task',expiredExecutor,['Done']))
      .toThrow(/No eligible ACP executor/i)
    const expiredReviewer=pool.map(candidate=>candidate.profileId===pool[1].profileId
      ? {...candidate,validUntil:'2000-01-01T00:00:00.000Z'} : candidate)
    expect(()=>route('Local task',expiredReviewer,['Done']))
      .toThrow(/No eligible ACP reviewer/i)
  })

  it('refuses a candidate pool without a declared distinct reviewer identity',()=>{
    const profileCandidates=candidates()
    profileCandidates[1]={...profileCandidates[1],declaredVendor:'Vendor A',declaredModel:'Model A'}
    expect(()=>route('Local task',profileCandidates,['Done']))
      .toThrow(/No eligible ACP reviewer/i)
  })

  it('produces the same route and exclusions when a retry reorders its candidate pool',()=>{
    const pool=candidates()
    const forward=route('Make a local feature',pool)
    const reversed=route('Make a local feature',[...pool].reverse())
    expect(reversed).toEqual(forward)
  })

  it('selects a declared higher-capability fallback and reserves a distinct reviewer within the mission cost ceiling',()=>{
    const pool: AcpAdaptiveCandidateInput[] = [
      {profileId:`parallax-acp-${'1'.repeat(32)}`,declaredVendor:'Vendor A',declaredModel:'Small',
        capabilities:['code','review'],supportedComplexity:[1,2],costSource:'operator_declared',usdPerDispatch:0.01,
        evidenceReference:'owner-declared:small',validUntil:'2099-01-01T00:00:00.000Z',available:true},
      {profileId:`parallax-acp-${'2'.repeat(32)}`,declaredVendor:'Vendor B',declaredModel:'Large',
        capabilities:['code','review'],supportedComplexity:[1,2,3,4],costSource:'operator_declared',usdPerDispatch:0.03,
        evidenceReference:'owner-declared:large',validUntil:'2099-01-01T00:00:00.000Z',available:true},
      {profileId:`parallax-acp-${'3'.repeat(32)}`,declaredVendor:'Vendor C',declaredModel:'Auditor',
        capabilities:['review'],supportedComplexity:[1,2,3,4],costSource:'operator_declared',usdPerDispatch:0.02,
        evidenceReference:'owner-declared:auditor',validUntil:'2099-01-01T00:00:00.000Z',available:true},
    ]
    const result=route('Make a small local change',pool)
    expect(result.executor.profileId).toBe(pool[0].profileId)
    expect(result.escalation?.profileId).toBe(pool[1].profileId)
    expect(result.reviewer.profileId).toBe(pool[2].profileId)
    expect(result.declaredMaximumMissionCostUsd).toBe(0.06)
    expect(result.executor.complexity).toBe(2)
    expect(result.escalation).toMatchObject({complexity:3, score:result.executor.score + 3,
      signals:{...result.executor.signals,priorFailures:1}})
    expect(result.reviewer.complexity).toBe(3)
  })

  it('does not reserve a fallback or reviewer unable to handle the failure-adjusted level',()=>{
    const [primary, reviewer]=candidates()
    const fallback={...primary,profileId:`parallax-acp-${'3'.repeat(32)}`,declaredVendor:'Vendor C',
      declaredModel:'Larger',supportedComplexity:[2,3,4] as const,usdPerDispatch:0.03}
    const pool=[{...primary,supportedComplexity:[2] as const}, {...reviewer,supportedComplexity:[2] as const}, fallback]
    expect(route('Make a small local change',pool).escalation).toBeUndefined()
    const result=route('Make a small local change',[...pool,{...reviewer,
      profileId:`parallax-acp-${'4'.repeat(32)}`,declaredVendor:'Vendor D',declaredModel:'Audit L3',
      supportedComplexity:[3,4],usdPerDispatch:0.02}])
    expect(result.escalation?.profileId).toBe(fallback.profileId)
    expect(result.reviewer.identity.vendor).toBe('Vendor D')
  })

  it('does not escalate to a different profile declaring the same model',()=>{
    const pool=candidates()
    pool[0]={...pool[0]!,supportedComplexity:[1,2],usdPerDispatch:0.01,capabilities:['code','review']}
    pool[1]={...pool[0]!,profileId:`parallax-acp-${'3'.repeat(32)}`,supportedComplexity:[1,2,3,4],usdPerDispatch:0.02}
    pool.push({...pool[0]!,profileId:`parallax-acp-${'4'.repeat(32)}`,declaredVendor:'Other',declaredModel:'Reviewer',capabilities:['review'],usdPerDispatch:0.02})
    const result=route('Make a small local change',pool)
    expect(result.executor.profileId).toBe(pool[0].profileId)
    expect(result.escalation).toBeUndefined()
    expect(result.reviewer.profileId).toBe(pool[2]!.profileId)
  })

  it('omits the optional fallback when primary, fallback and independent review exceed the declared mission ceiling',()=>{
    const pool: AcpAdaptiveCandidateInput[] = [
      {profileId:`parallax-acp-${'4'.repeat(32)}`,declaredVendor:'Vendor D',declaredModel:'Small',
        capabilities:['code','review'],supportedComplexity:[1,2],costSource:'operator_declared',usdPerDispatch:0.02,
        evidenceReference:'owner-declared:small',validUntil:'2099-01-01T00:00:00.000Z',available:true},
      {profileId:`parallax-acp-${'5'.repeat(32)}`,declaredVendor:'Vendor E',declaredModel:'Large',
        capabilities:['code','review'],supportedComplexity:[1,2,3,4],costSource:'operator_declared',usdPerDispatch:0.04,
        evidenceReference:'owner-declared:large',validUntil:'2099-01-01T00:00:00.000Z',available:true},
      {profileId:`parallax-acp-${'6'.repeat(32)}`,declaredVendor:'Vendor F',declaredModel:'Auditor',
        capabilities:['review'],supportedComplexity:[1,2,3,4],costSource:'operator_declared',usdPerDispatch:0.05,
        evidenceReference:'owner-declared:auditor',validUntil:'2099-01-01T00:00:00.000Z',available:true},
    ]
    const result=route('Make a small local change',pool)
    expect(result.escalation).toBeUndefined()
    expect(result.declaredMaximumMissionCostUsd).toBe(0.06)
  })
})
