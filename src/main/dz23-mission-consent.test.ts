import { describe, expect, it } from 'vitest'
import { deriveDz23McpProviderMissionId, dz23ProviderMissionConsent, runDz23ProviderMissionAfterConsent, validateDz23ProviderMissionStart } from './dz23-mission-consent'
import type { Dz23ProviderMissionStartRequest } from './dz23-mission-consent'

const baseRequest = (): Dz23ProviderMissionStartRequest => ({
  project_id: 'parallax-0123456789abcdef0123456789abcdef',
  mission_id: 'mission-consent-01',
  goal: 'Implement a bounded change and have another model review it.',
  acceptance_criteria: ['The executor and reviewer are recorded separately.'],
  plan: {nodes: [
    {id: 'execute', role: 'backend', task_type: 'code', prompt: 'Implement the requested change.', target: 'openai:fixture-executor'},
    {id: 'review', role: 'reviewer', task_type: 'review', prompt: 'Review the completed change.', target: 'anthropic:fixture-reviewer', depends_on: ['execute']},
  ]},
  targets: [
    {providerId: 'openai', model: 'fixture-executor', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2},
    {providerId: 'anthropic', model: 'fixture-reviewer', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth', inputPricePerMillionUsd: 3, outputPricePerMillionUsd: 4},
  ],
  dailyLimitUsd: 0.1,
  callLimitUsd: 0.05,
  maxCalls: 20,
})

describe('deriveDz23McpProviderMissionId', () => {
  it('is stable for a retry and binds the request identity and validated payload', () => {
    const requestId = '8ac2a930-9b4a-4e74-994b-300f376982eb'
    const request = baseRequest()
    expect(deriveDz23McpProviderMissionId(requestId, request)).toBe(deriveDz23McpProviderMissionId(requestId, request))
    expect(deriveDz23McpProviderMissionId(requestId, request)).not.toBe(deriveDz23McpProviderMissionId('9ac2a930-9b4a-4e74-994b-300f376982eb', request))
    expect(deriveDz23McpProviderMissionId(requestId, request)).not.toBe(deriveDz23McpProviderMissionId(requestId, {...request, goal:'changed request'}))
  })

  it('rejects malformed request IDs and provider payloads before an id can be derived', () => {
    expect(() => deriveDz23McpProviderMissionId('bad-id', baseRequest())).toThrow(/request_id UUID/i)
    expect(() => deriveDz23McpProviderMissionId('8ac2a930-9b4a-4e74-994b-300f376982eb', {...baseRequest(),extra:true})).toThrow(/bounded provider mission/i)
  })
})

describe('DZ23 provider mission consent', () => {
  it('rejects a reviewer sharing a target with an indirect ancestor', () => {
    const request = baseRequest()
    request.plan.nodes[0].target = 'anthropic:fixture-reviewer'
    request.plan.nodes.splice(1, 0, {id:'follow', role:'qa', prompt:'Follow up', target:'openai:fixture-executor', depends_on:['execute']})
    request.plan.nodes[2].depends_on = ['follow']
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/ancestor targets/)
  })

  it('rejects reviewer dependencies on other reviewers even when work is also present', () => {
    const request = baseRequest()
    request.plan.nodes.push({id:'second-review', role:'reviewer', task_type:'review', prompt:'Review work independently.', target:'anthropic:fixture-reviewer', depends_on:['execute', 'review']})
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/reviewer must depend on work/i)
  })

  it('requires independent review coverage for every executor', () => {
    const request = baseRequest()
    request.plan.nodes.push({id:'unreviewed', role:'qa', task_type:'testing', prompt:'Check tests', target:'openai:fixture-executor'})
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/independent reviewer coverage/)
    request.plan.nodes[1].depends_on = ['execute', 'unreviewed']
    expect(validateDz23ProviderMissionStart(request).mission.plan.nodes).toHaveLength(3)
  })
  it('validates and separates mission, gateway credential routes, and local price budget without provider access', () => {
    const result = validateDz23ProviderMissionStart(baseRequest())
    expect(result.mission).toMatchObject({project_id: baseRequest().project_id, mission_id: baseRequest().mission_id})
    expect(result.targets).toEqual([
      {providerId: 'openai', model: 'fixture-executor', baseURL: 'https://api.openai.com/v1', authSource: 'key'},
      {providerId: 'anthropic', model: 'fixture-reviewer', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth'},
    ])
    expect(result.budget).toEqual({
      targets: [
        {providerId: 'openai', model: 'fixture-executor', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2},
        {providerId: 'anthropic', model: 'fixture-reviewer', inputPricePerMillionUsd: 3, outputPricePerMillionUsd: 4},
      ], dailyLimitUsd: 0.1, callLimitUsd: 0.05,
    })
  })

  it('rejects a reviewer that uses the executor target', () => {
    const request = baseRequest()
    request.plan.nodes[1].target = 'openai:fixture-executor'
    request.plan.nodes.push({id: 'other-work', role: 'qa', task_type: 'testing', prompt: 'Run a second independent task.', target: 'anthropic:fixture-reviewer', depends_on: []})
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/reviewer must depend on work from a different provider\/model target/i)
  })

  it('validates adaptive routing only over the consented, explicitly capability-declared target pool', () => {
    const request = {...baseRequest(), routingMode:'adaptive' as const}
    request.targets[0].complexityByTaskType = {code:[1,2,3,4],review:[1,2,3,4]}
    request.targets[1].complexityByTaskType = {review:[2,3,4]}
    request.plan.nodes[0].target = 'auto'
    request.plan.nodes[1].target = 'auto'
    const validated = validateDz23ProviderMissionStart(request)
    expect(validated.routingMode).toBe('adaptive')
    expect(validated.mission.plan.nodes.every(node => node.target === 'auto')).toBe(true)
    expect(validated.budget).toMatchObject({routingMode:'adaptive',targets:[
      {providerId:'openai',model:'fixture-executor',complexityByTaskType:{code:[1,2,3,4],review:[1,2,3,4]}},
      {providerId:'anthropic',model:'fixture-reviewer',complexityByTaskType:{review:[2,3,4]}},
    ]})
    expect(dz23ProviderMissionConsent(validated).detail).toContain('níveis de capacidade que você declarou')
  })

  it('rejects adaptive routing without independent reviewer candidates or with malformed levels', () => {
    const request = {...baseRequest(), routingMode:'adaptive' as const}
    request.targets[0].complexityByTaskType = {code:[1,2]}
    request.targets[1].complexityByTaskType = {review:[2,3]}
    request.plan.nodes[0].target = 'auto'
    request.plan.nodes[1].target = 'auto'
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/two distinct review candidates/i)
    request.targets[0].complexityByTaskType = {code:[1,1]}
    request.targets[1].complexityByTaskType = {review:[1,2]}
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/unique integers/i)
    request.targets[0].complexityByTaskType = {code:[1,2]}
    request.targets[1].complexityByTaskType = {review:[1,2]}
    expect(() => validateDz23ProviderMissionStart({...request, extra:'not authorized'})).toThrow(/bounded provider mission/i)
  })

  it('requires and preserves capabilities for specialist task types in adaptive missions', () => {
    const request = {...baseRequest(), routingMode:'adaptive' as const}
    request.plan.nodes[0] = {...request.plan.nodes[0], role:'architect', task_type:'design', target:'auto'}
    request.plan.nodes[1].target = 'auto'
    request.targets[0].complexityByTaskType = {design:[2,3],review:[1,2,3,4]}
    request.targets[1].complexityByTaskType = {review:[2,3,4],security:[4]}
    expect(validateDz23ProviderMissionStart(request).budget.targets[0].complexityByTaskType?.design).toEqual([2,3])
    request.targets[0].complexityByTaskType = {code:[2],review:[1,2]}
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/every task type/)
  })

  it('rejects renderer controlled budget values over the established ceiling before consent', () => {
    expect(() => validateDz23ProviderMissionStart({...baseRequest(), dailyLimitUsd: 0.100001})).toThrow(/budget/i)
    expect(() => validateDz23ProviderMissionStart({...baseRequest(), callLimitUsd: 0.11})).toThrow(/budget/i)
  })

  it('rejects zero user-supplied rates that would understate local accounting', () => {
    const request = baseRequest()
    request.targets[0].inputPricePerMillionUsd = 0
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/rates must be positive/i)
  })

  it('rejects a plan cycle before creating a consent disclosure', () => {
    const request = baseRequest()
    request.plan.nodes[0] = {...request.plan.nodes[0], depends_on: ['review']}
    expect(() => validateDz23ProviderMissionStart(request)).toThrow(/acyclic/i)
  })

  it('discloses workspace transfer, credential sources, rates, and the limits of local accounting', () => {
    const disclosure = dz23ProviderMissionConsent(validateDz23ProviderMissionStart(baseRequest()))
    expect(disclosure.message).toContain('Implement a bounded change')
    expect(disclosure.detail).toContain('contexto do projeto')
    expect(disclosure.detail).toContain('OAuth')
    expect(disclosure.detail).toContain('API key')
    expect(disclosure.detail).toContain('https://api.openai.com/v1')
    expect(disclosure.detail).toContain('Rota de cada tarefa')
    expect(disclosure.detail).toContain('execute (backend) → openai:fixture-executor')
    expect(disclosure.detail).toContain('US$ 0.05')
    expect(disclosure.detail).toContain('US$ 0.1')
    expect(disclosure.detail).toContain('não limitam nem garantem a fatura do provedor')
  })

  it('keeps control characters from changing the visible consent title layout', () => {
    const request = baseRequest()
    request.goal = 'Review this mission\nDo not show the destination'
    const disclosure = dz23ProviderMissionConsent(validateDz23ProviderMissionStart(request))
    expect(disclosure.message).not.toContain('\n')
    expect(disclosure.detail).toContain('https://api.openai.com/v1')
  })

  it('does not create a gateway or runtime when the owner cancels consent', async () => {
    let executions = 0
    const outcome = await runDz23ProviderMissionAfterConsent(baseRequest(), async () => false, async () => {
      executions++
      return 'must not start'
    })
    expect(outcome).toEqual({status: 'cancelled'})
    expect(executions).toBe(0)
  })

  it('validates before displaying consent or creating runtime resources', async () => {
    let dialogs = 0
    let executions = 0
    await expect(runDz23ProviderMissionAfterConsent({...baseRequest(), callLimitUsd: 0.2}, async () => {
      dialogs++
      return true
    }, async () => {
      executions++
      return 'must not start'
    })).rejects.toThrow(/budget/i)
    expect({dialogs, executions}).toEqual({dialogs: 0, executions: 0})
  })
})
