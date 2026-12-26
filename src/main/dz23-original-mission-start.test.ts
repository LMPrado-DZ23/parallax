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

  it.each(['round_robin', 'provider_diversity', 'model_diversity', 'cost_optimized', 'latency_optimized'])(
    'routes %s through the embedded runtime ordering while preserving independent review', routing_strategy => {
      const result = adaptOriginalMissionStart({...dag(), routing_strategy}, policy())
      const work = result.plan.nodes.find(n => n.id === 'work')!
      const review = result.plan.nodes.find(n => n.id === 'review')!
      expect(work.target).not.toBe(review.target)
      expect(result.targets.map(t => `${t.providerId}:${t.model}`)).toContain(work.target)
      expect(result.targets.map(t => `${t.providerId}:${t.model}`)).toContain(review.target)
    })

  it('rejects conflicting pinned targets for a routing strategy', () => {
    expect(() => adaptOriginalMissionStart({...dag(), routing_strategy:'round_robin'},
      {...policy(), targetByNode:{work:policy().executorTarget}})).toThrow(/pinned/)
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
