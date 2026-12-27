import { describe, expect, it, vi } from 'vitest'
import { adaptOriginalMissionStart, runOriginalMissionStart, type OriginalMissionProviderPolicy } from './dz23-original-mission-start'

const policy = (): OriginalMissionProviderPolicy => ({
  projectId: 'parallax-0123456789abcdef0123456789abcdef',
  executorTarget: 'openai:worker',
  reviewerTarget: 'anthropic:review',
  targets: [
    { providerId: 'openai', model: 'worker', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
    { providerId: 'anthropic', model: 'review', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth', inputPricePerMillionUsd: 3, outputPricePerMillionUsd: 4 },
    { providerId: 'deepseek', model: 'extra', baseURL: 'https://api.deepseek.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
  ],
  dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 10,
})

const request = () => ({
  project_id: policy().projectId, mission_id: 'selection', goal: 'Review change',
  plan: { nodes: [
    { id: 'work', prompt: 'Implement' },
    { id: 'review', role: 'reviewer', prompt: 'Review', depends_on: ['work'] },
  ] },
})

describe('original mission target selection', () => {
  it.each([undefined, 'first'] as const)('sends only selected targets with strategy %s', strategy => {
    const p = policy()
    const result = adaptOriginalMissionStart({ ...request(), routing_strategy: strategy }, p)
    expect(result.targets.map(t => t.providerId)).toEqual(['openai', 'anthropic'])
    expect(result.plan.nodes.map(n => n.target)).toEqual(['openai:worker', 'anthropic:review'])
    expect(p.targets).toHaveLength(3)
    result.targets[0].model = 'changed'
    expect(p.targets[0].model).toBe('worker')
  })

  it('includes an explicitly selected additional target and excludes unused targets', () => {
    const p = policy()
    p.targetByNode = { work: 'deepseek:extra' }
    const result = adaptOriginalMissionStart(request(), p)
    expect(result.targets.map(t => t.providerId)).toEqual(['anthropic', 'deepseek'])
    expect(result.plan.nodes[0].target).toBe('deepseek:extra')
  })

  it('rejects unauthorized selections before native dispatch', async () => {
    const native = vi.fn()
    await expect(runOriginalMissionStart(request(), { ...policy(), targetByNode: { work: 'other:model' } }, native))
      .rejects.toThrow(/not authorized/)
    expect(native).not.toHaveBeenCalled()
  })

  it('rejects duplicate authorized targets even when unused', () => {
    const p = policy()
    p.targets.push({ ...p.targets[2] })
    expect(() => adaptOriginalMissionStart(request(), p)).toThrow(/not authorized/)
  })

  it('preserves the full adaptive candidate pool', () => {
    const p = policy()
    p.routingMode = 'adaptive'
    for (const target of p.targets) target.complexityByTaskType = { general: [1], review: [1] }
    const result = adaptOriginalMissionStart(request(), p)
    expect(result.targets).toHaveLength(3)
    expect(result.plan.nodes.every(n => n.target === 'auto')).toBe(true)
  })
})
