import { describe, expect, it, vi } from 'vitest'
import { adaptOriginalMissionStart, runOriginalMissionStart, type OriginalMissionProviderPolicy } from './dz23-original-mission-start'
import { runDz23ProviderMissionAfterConsent, type ValidatedDz23ProviderMissionStart } from './dz23-mission-consent'

const policy = (): OriginalMissionProviderPolicy => ({
  projectId: 'parallax-0123456789abcdef0123456789abcdef',
  executorTarget: 'openai:fixture-worker', reviewerTarget: 'anthropic:fixture-reviewer',
  targets: [
    { providerId: 'openai', model: 'fixture-worker', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
    { providerId: 'anthropic', model: 'fixture-reviewer', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth', inputPricePerMillionUsd: 3, outputPricePerMillionUsd: 4 },
  ], dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 10,
})
const request = () => ({ project_id: policy().projectId, mission_id: 'mission-01', goal: 'Implement a change',
  acceptance_criteria: ['Review the change'], plan: { nodes: [
    { id: 'work', role: 'worker', prompt: 'Implement the change' },
    { id: 'review', role: 'reviewer', prompt: 'Review the change', depends_on: ['work'] },
  ] } })

describe('original mission start bounded provider slice', () => {
  it.each([1, 2, 3])('preserves %i maximum attempts per node through native dispatch', async max_attempts => {
    const input = request()
    const nodes = input.plan.nodes.map(node => ({ ...node, max_attempts }))
    const execute = vi.fn(async (value: ValidatedDz23ProviderMissionStart) => value)
    const native = (value: ReturnType<typeof adaptOriginalMissionStart>) =>
      runDz23ProviderMissionAfterConsent(value, async () => true, execute)
    const result = await runOriginalMissionStart({ ...input, plan: { nodes } }, policy(), native)
    expect(result.status).toBe('started')
    expect(execute.mock.calls[0][0].mission.plan.nodes.map(node => node.max_attempts)).toEqual([max_attempts, max_attempts])
    expect(execute.mock.calls[0][0].maxCalls).toBe(policy().maxCalls)
    expect(execute.mock.calls[0][0].budget.callLimitUsd).toBe(policy().callLimitUsd)
    expect(execute.mock.calls[0][0].budget.dailyLimitUsd).toBe(policy().dailyLimitUsd)
  })

  it.each([0, 4, -1, 1.5, '2', null, NaN, Infinity])('rejects invalid max_attempts %s before dispatch', async max_attempts => {
    const input = request()
    const native = vi.fn()
    await expect(runOriginalMissionStart({ ...input, plan: { nodes: input.plan.nodes.map(node => ({ ...node, max_attempts })) } }, policy(), native)).rejects.toThrow()
    expect(native).not.toHaveBeenCalled()
  })

  it('leaves omitted attempts to the native runtime default', () => {
    expect(adaptOriginalMissionStart(request(), policy()).plan.nodes.every(node => node.max_attempts === undefined)).toBe(true)
  })

  it('preserves the mission identity, prompts and dependencies and uses trusted targets', () => {
    const result = adaptOriginalMissionStart(request(), policy())
    expect(result.mission_id).toBe('mission-01')
    expect(result.plan.nodes).toMatchObject([
      { id: 'work', prompt: 'Implement the change', executor: 'delegate', target: 'openai:fixture-worker' },
      { id: 'review', prompt: 'Review the change', depends_on: ['work'], target: 'anthropic:fixture-reviewer' },
    ])
    expect(result.targets).not.toBe(policy().targets)
  })

  it.each(['lease_token', 'resume_plan', 'roles', 'routing_strategy', 'max_iterations'])(
    'rejects unsupported %s before dispatch', async key => {
      const native = vi.fn()
      await expect(runOriginalMissionStart({ ...request(), [key]: 'unsupported' }, policy(), native)).rejects.toThrow()
      expect(native).not.toHaveBeenCalled()
    })

  it('rejects invalid idempotency keys before dispatch', async () => {
    const native=vi.fn()
    await expect(runOriginalMissionStart({...request(),idempotency_key:'short'},policy(),native)).rejects.toThrow()
    expect(native).not.toHaveBeenCalled()
  })

  it('rejects other projects, duplicate targets and invalid dependencies', () => {
    expect(() => adaptOriginalMissionStart({ ...request(), project_id: 'other' }, policy())).toThrow()
    expect(() => adaptOriginalMissionStart(request(), { ...policy(), reviewerTarget: policy().executorTarget })).toThrow()
    const invalid = request(); invalid.plan.nodes[1].depends_on = ['missing']
    expect(() => adaptOriginalMissionStart(invalid, policy())).toThrow()
  })

  it('uses the native consent path and never executes on denial', async () => {
    const execute = vi.fn(async () => 'started')
    const consent = vi.fn(async () => false)
    const native = vi.fn((value) => runDz23ProviderMissionAfterConsent(value, consent, execute))
    expect(await runOriginalMissionStart(request(), policy(), native)).toEqual({ status: 'cancelled' })
    expect(consent).toHaveBeenCalledOnce()
    expect(execute).not.toHaveBeenCalled()
  })

  it('passes the validated request to the native executor after consent', async () => {
    const execute = vi.fn(async () => ({ job_id: 'fixture-job' }))
    const native = (value: ReturnType<typeof adaptOriginalMissionStart>) =>
      runDz23ProviderMissionAfterConsent(value, async () => true, execute)
    expect(await runOriginalMissionStart(request(), policy(), native)).toEqual({ status: 'started', result: { job_id: 'fixture-job' } })
    expect(execute).toHaveBeenCalledOnce()
    expect(execute.mock.calls[0]).toBeDefined()
  })
})

describe('original mission multi-node DAG', () => {
  const dag = () => ({ ...request(), plan: { nodes: [
    { id: 'review', role: 'reviewer', prompt: 'Review both changes', depends_on: ['work', 'follow'] },
    { id: 'follow', role: 'worker', prompt: 'Follow up', depends_on: ['work'] },
    { id: 'work', role: 'worker', prompt: 'Implement' },
  ] } })

  it.each(['first', 'round_robin', 'provider_diversity', 'model_diversity', 'cost_optimized', 'latency_optimized'])(
    'routes %s using authorized targets with independent review', routing_strategy => {
      const result = adaptOriginalMissionStart({...dag(), routing_strategy}, policy())
      const byId = new Map(result.plan.nodes.map(n => [n.id, n.target]))
      expect(byId.get('review')).not.toBe(byId.get('work'))
      expect(byId.get('review')).not.toBe(byId.get('follow'))
      expect(new Set(result.targets.map(t => `${t.providerId}:${t.model}`))).toEqual(new Set(byId.values()))
    })

  it('uses configured prices and rejects unknown prices before dispatch', () => {
    const p = policy()
    p.targets[0].inputPricePerMillionUsd = 20
    const result = adaptOriginalMissionStart({...dag(), routing_strategy: 'cost_optimized'}, p)
    expect(result.plan.nodes.find(n => n.id === 'work')?.target).toBe(p.reviewerTarget)
    p.targets[0].inputPricePerMillionUsd = NaN
    expect(() => adaptOriginalMissionStart({...dag(), routing_strategy: 'cost_optimized'}, p)).toThrow()
  })

  it('keeps stable policy order when latency is unknown', () => {
    const result = adaptOriginalMissionStart({...dag(), routing_strategy: 'latency_optimized'}, policy())
    expect(result.plan.nodes.find(n => n.id === 'work')?.target).toBe(policy().executorTarget)
  })

  it('spreads workers across eligible targets and reserves a reviewer', () => {
    const p = policy()
    p.targets.push({providerId:'deepseek',model:'third',baseURL:'https://api.deepseek.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2})
    const result = adaptOriginalMissionStart({...dag(), routing_strategy:'round_robin'}, p)
    const byId = new Map(result.plan.nodes.map(n => [n.id, n.target]))
    expect(byId.get('work')).not.toBe(byId.get('follow'))
    expect(byId.get('review')).not.toBe(byId.get('work'))
    expect(byId.get('review')).not.toBe(byId.get('follow'))
  })

  it.each(['provider_diversity', 'model_diversity'])('interleaves targets for %s', routing_strategy => {
    const p = policy()
    const first = p.targets[0]
    p.targets = [
      {...first, model:'a'},
      {...first, model: routing_strategy === 'model_diversity' ? 'a' : 'b',
        providerId: routing_strategy === 'model_diversity' ? 'anthropic' : 'openai',
        baseURL: routing_strategy === 'model_diversity' ? 'https://api.anthropic.com/v1' : first.baseURL},
      {...p.targets[1], model:'c'},
      {providerId:'deepseek',model:'d',baseURL:'https://api.deepseek.com/v1',authSource:'key',
        inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
    ]
    const result = adaptOriginalMissionStart({...request(), routing_strategy, plan:{nodes:[
      {id:'a',prompt:'A'}, {id:'b',prompt:'B'}, {id:'c',prompt:'C'},
      {id:'review',role:'reviewer',prompt:'Review',depends_on:['a','b','c']},
    ]}}, p)
    expect(result.plan.nodes[0].target).toBe('openai:a')
    expect(result.plan.nodes[1].target).toBe('anthropic:c')
    expect(result.plan.nodes[3].target).not.toBe(result.plan.nodes[0].target)
  })

  it('rejects unauthorized selections and adaptive strategy conflicts', () => {
    expect(() => adaptOriginalMissionStart({...dag()}, {...policy(), targetByNode:{work:'other:model'}})).toThrow(/authorized/)
    expect(() => adaptOriginalMissionStart({...dag(), routing_strategy:'round_robin'}, {...policy(), routingMode:'adaptive'})).toThrow(/Adaptive/)
  })

  it('accepts explicit first in adaptive mode without pinning targets', () => {
    const p = policy()
    p.targets.forEach(t => { t.complexityByTaskType = {general:[1,2], review:[1,2]} })
    const result = adaptOriginalMissionStart({...request(), routing_strategy:'first'}, {...p, routingMode:'adaptive'})
    expect(result.plan.nodes.every(n => n.target === 'auto')).toBe(true)
    expect(result.routingDisclosure).toBeUndefined()
  })

  it('discloses actual two-target fallback and reservation before consent', async () => {
    const native = (value: ReturnType<typeof adaptOriginalMissionStart>) =>
      runDz23ProviderMissionAfterConsent(value, async disclosure => {
        expect(disclosure.detail).toContain('solicitado provider_diversity')
        expect(disclosure.detail).toContain('efetivo first')
        expect(disclosure.detail).toContain('destino foi reservado')
        expect(disclosure.detail).toContain('diversidade solicitada não foi alcançada')
        expect(disclosure.detail).toContain('review (reviewer)')
        return false
      }, async () => { throw new Error('must not execute') })
    expect(await runOriginalMissionStart({...dag(), routing_strategy:'provider_diversity'}, policy(), native))
      .toEqual({status:'cancelled'})
  })

  it('discloses unknown latency fallback with two targets', async () => {
    const result = adaptOriginalMissionStart({...request(), routing_strategy:'latency_optimized'}, policy())
    expect(result.routingDisclosure).toMatchObject({requested:'latency_optimized', effective:'first', distinctProviders:2, distinctModels:2})
    expect(result.routingDisclosure?.warnings.join(' ')).toContain('no latency samples')
  })

  it('reports reduced model diversity when two providers expose the same model name', () => {
    const p = policy()
    p.targets[1].model = p.targets[0].model
    p.reviewerTarget = `anthropic:${p.targets[0].model}`
    const result = adaptOriginalMissionStart({...dag(), routing_strategy:'model_diversity'}, p)
    expect(result.routingDisclosure?.distinctModels).toBe(1)
    expect(result.routingDisclosure?.warnings.join(' ')).toContain('diversidade solicitada não foi alcançada')
  })

  it.each([undefined, NaN, Infinity, 0, -1])('rejects unknown or invalid price %s before consent', async price => {
    const p = policy()
    p.targets[1].inputPricePerMillionUsd = price as number
    const native = vi.fn()
    await expect(runOriginalMissionStart({...request(), routing_strategy:'cost_optimized'}, p, native)).rejects.toThrow(/prices/)
    expect(native).not.toHaveBeenCalled()
  })

  it('rejects a disclosure whose counts disagree with the authorized routes', async () => {
    const result = adaptOriginalMissionStart({...request(), routing_strategy:'latency_optimized'}, policy())
    result.routingDisclosure!.distinctProviders = 1
    const consent = vi.fn(async () => true)
    await expect(runDz23ProviderMissionAfterConsent(result, consent, async () => true)).rejects.toThrow(/disclosure/)
    expect(consent).not.toHaveBeenCalled()
  })

  it('rejects a conflicting routing strategy even with pinned node targets', () => {
    expect(() => adaptOriginalMissionStart({...dag(), routing_strategy:'round_robin'},
      {...policy(), targetByNode:{work:policy().executorTarget}})).toThrow(/routing_strategy/)
  })

  it('passes adaptive routing and capability declarations to the native mission', () => {
    const p = policy()
    p.targets[0].complexityByTaskType = {general:[1,2],review:[1,2]}
    p.targets[1].complexityByTaskType = {general:[3,4],review:[3,4]}
    const result = adaptOriginalMissionStart(request(), {...p, routingMode:'adaptive'})
    expect(result.routingMode).toBe('adaptive')
    expect(result.plan.nodes.every(n => n.target === 'auto')).toBe(true)
    expect(result.targets[1].complexityByTaskType?.review).toEqual([3,4])
    expect(() => adaptOriginalMissionStart(request(), {...p,routingMode:'adaptive',targetByNode:{work:p.executorTarget}})).toThrow(/Adaptive/)
  })

  it('rejects adaptive routing without declared independent review capabilities', () => {
    expect(() => adaptOriginalMissionStart(request(), {...policy(),routingMode:'adaptive'})).toThrow(/adaptive/i)
  })

  it('preserves out-of-order dependencies and pins every role to its authorized target', () => {
    const result = adaptOriginalMissionStart(dag(), policy())
    expect(result.plan.nodes).toMatchObject([
      { id: 'review', depends_on: ['work', 'follow'], target: policy().reviewerTarget },
      { id: 'follow', depends_on: ['work'], target: policy().executorTarget },
      { id: 'work', target: policy().executorTarget },
    ])
  })

  it('preserves specialist roles and explicit task types', () => {
    const input = {...request(), plan: {nodes: [
      {id: 'design', role: 'architect', task_type: 'design', prompt: 'Design'},
      {id: 'security', role: 'security', prompt: 'Assess', depends_on: ['design']},
      {id: 'review', role: 'reviewer', task_type: 'review', prompt: 'Review', depends_on: ['design', 'security']},
    ]}}
    expect(adaptOriginalMissionStart(input, policy()).plan.nodes).toMatchObject([
      {role: 'architect', task_type: 'design', target: policy().executorTarget},
      {role: 'security', target: policy().executorTarget},
      {role: 'reviewer', task_type: 'review', target: policy().reviewerTarget},
    ])
  })

  it('uses explicit per-node targets while checking each reviewer against its dependencies', () => {
    const input = dag()
    const selected = {...policy(), targetByNode: {follow: policy().reviewerTarget, review: policy().executorTarget}}
    expect(() => adaptOriginalMissionStart(input, selected)).toThrow(/distinct target/)
    expect(() => adaptOriginalMissionStart(input, {...policy(), targetByNode: {missing: policy().executorTarget}})).toThrow(/Unknown/)
    const result = adaptOriginalMissionStart(input, {...policy(), targetByNode: {follow: policy().reviewerTarget, review: 'deepseek:third'},
      targets: [...policy().targets, {providerId:'deepseek',model:'third',baseURL:'https://api.deepseek.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2}]})
    expect(result.plan.nodes[0].target).toBe('deepseek:third')
  })

  it('supports separate reviewers covering separate workers', () => {
    const input = { ...request(), plan: { nodes: [
      { id: 'a', role: 'worker', prompt: 'A' },
      { id: 'b', role: 'worker', prompt: 'B' },
      { id: 'ra', role: 'reviewer', prompt: 'Review A', depends_on: ['a'] },
      { id: 'rb', role: 'reviewer', prompt: 'Review B', depends_on: ['b'] },
    ] } }
    expect(adaptOriginalMissionStart(input, policy()).plan.nodes).toHaveLength(4)
  })

  it.each([
    ['cycle', (d: ReturnType<typeof dag>) => { d.plan.nodes[2].depends_on = ['follow'] }],
    ['missing dependency', (d: ReturnType<typeof dag>) => { d.plan.nodes[1].depends_on = ['missing'] }],
    ['duplicate dependency', (d: ReturnType<typeof dag>) => { d.plan.nodes[0].depends_on = ['work', 'work'] }],
    ['unreviewed worker', (d: ReturnType<typeof dag>) => { d.plan.nodes[0].depends_on = ['follow'] }],
    ['review before work', (d: ReturnType<typeof dag>) => { d.plan.nodes[1].depends_on = ['review'] }],
    ['duplicate id', (d: ReturnType<typeof dag>) => { d.plan.nodes[1].id = 'work' }],
  ])('rejects %s before dispatch', async (_name, mutate) => {
    const input = dag()
    mutate(input)
    const native = vi.fn()
    await expect(runOriginalMissionStart(input, policy(), native)).rejects.toThrow()
    expect(native).not.toHaveBeenCalled()
  })

  it('rejects unsupported node semantics and target policies', () => {
    const input = dag()
    expect(() => adaptOriginalMissionStart({ ...input, plan: { nodes: input.plan.nodes.map(n => ({ ...n, output_schema: {} })) } }, policy())).toThrow()
    expect(() => adaptOriginalMissionStart(input, { ...policy(), reviewerTarget: policy().executorTarget })).toThrow()
    expect(() => adaptOriginalMissionStart({ ...input, plan: { nodes: input.plan.nodes.map(n => ({ ...n, max_attempts: 4 })) } }, policy())).toThrow()
  })

  it('preserves validated structured output schemas through the original adapter', () => {
    const input = dag()
    const schema = {type: 'object', properties: {ok: {type: 'boolean'}}, required: ['ok']}
    const result = adaptOriginalMissionStart({...input, plan: {nodes: input.plan.nodes.map(n =>
      n.id === 'work' ? {...n, output_schema: schema} : n)}}, policy())
    expect(result.plan.nodes.find(n => n.id === 'work')?.output_schema).toEqual(schema)
  })
})
