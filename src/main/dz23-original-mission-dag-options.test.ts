import { describe, expect, it, vi } from 'vitest'
import { adaptOriginalMissionStart, runOriginalMissionStart, type OriginalMissionProviderPolicy } from './dz23-original-mission-start'

const policy:OriginalMissionProviderPolicy = {
  projectId:'parallax-0123456789abcdef0123456789abcdef',
  executorTarget:'openai:worker', reviewerTarget:'anthropic:reviewer',
  targets:[
    {providerId:'openai',model:'worker',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
    {providerId:'anthropic',model:'reviewer',baseURL:'https://api.anthropic.com/v1',authSource:'oauth',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
  ], dailyLimitUsd:0.1,callLimitUsd:0.05,maxCalls:10,planWhenMissing:'single_worker_review',
}
const request = () => ({project_id:policy.projectId,mission_id:'dag-options',goal:'Review a change',
  plan:{nodes:[
    {id:'design',role:'architect',prompt:'Design'},
    {id:'review',role:'reviewer',prompt:'Review',depends_on:['design']},
  ]},
})

describe('original DAG scheduling declarations',()=>{
  it('accepts matching declarations and keeps the pinned DAG unchanged',async()=>{
    const input={...request(),roles:['reviewer','architect'],routing_strategy:'first',max_iterations:2}
    const native=vi.fn(async value=>value)
    const result=await runOriginalMissionStart(input,policy,native)
    expect(native).toHaveBeenCalledOnce()
    expect(result).toEqual(adaptOriginalMissionStart(request(),policy))
    expect(result.plan.nodes).toMatchObject([
      {role:'architect',target:policy.executorTarget},
      {role:'reviewer',target:policy.reviewerTarget,depends_on:['design']},
    ])
  })
  it.each([
    [{roles:['architect']},/roles/],
    [{roles:['architect','reviewer','qa']},/roles/],
    [{roles:['architect','reviewer','reviewer']},/roles/],
    [{roles:[]},/roles/],
    [{roles:['worker']},/./],
    [{routing_strategy:'unsupported'},/./],
    [{max_iterations:3},/max_iterations/],
    [{max_iterations:0},/./],
    [{max_iterations:1.5},/./],
  ])('rejects incompatible declaration %j before dispatch',async(options,error)=>{
    const native=vi.fn()
    await expect(runOriginalMissionStart({...request(),...options},policy,native)).rejects.toThrow(error)
    expect(native).not.toHaveBeenCalled()
  })
  it.each(['round_robin','provider_diversity','model_diversity','cost_optimized','latency_optimized'])(
    'accepts %s with an explicit DAG and preserves dependencies', strategy => {
      const result = adaptOriginalMissionStart({...request(),routing_strategy:strategy},policy)
      expect(result.plan.nodes[1]).toMatchObject({id:'review',depends_on:['design']})
      expect(result.plan.nodes[1].target).not.toBe(result.plan.nodes[0].target)
    })
  it.each([{roles:['reviewer']},{routing_strategy:'first'},{max_iterations:2}])(
    'rejects swarm options without an explicit DAG %j',async options=>{
      const {plan:_plan,...withoutPlan}=request()
      const native=vi.fn()
      await expect(runOriginalMissionStart({...withoutPlan,...options},policy,native)).rejects.toThrow(/explicit DAG/)
      expect(native).not.toHaveBeenCalled()
    })
})
