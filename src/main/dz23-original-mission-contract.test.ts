import { describe, expect, it, vi } from 'vitest'
import { originalMissionStartSchema } from '../mcp/mission-start-analysis'
import { runOriginalMissionStart, type OriginalMissionProviderPolicy } from './dz23-original-mission-start'

const policy: OriginalMissionProviderPolicy = {
  projectId: 'parallax-0123456789abcdef0123456789abcdef',
  executorTarget: 'openai:worker', reviewerTarget: 'anthropic:review',
  targets: [
    { providerId: 'openai', model: 'worker', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
    { providerId: 'anthropic', model: 'review', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
  ],
  dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 10,
}
const request = () => ({ project_id: policy.projectId, mission_id: 'mission-1', goal: 'Review change',
  plan: { nodes: [{ id: 'work', prompt: 'Implement' }, { id: 'review', role: 'reviewer', prompt: 'Review', depends_on: ['work'] }] },
})

describe('original provider contract boundary', () => {
  it.each(['acp', 'cli'] as const)('rejects %s nodes before dispatch', async executor => {
    const input = request()
    const extended = { ...input, plan: { nodes: [{ ...input.plan.nodes[0], executor, ...(executor === 'cli' ? { cli_id: 'codex' } : {}) }, input.plan.nodes[1]] } }
    expect(originalMissionStartSchema.safeParse(extended).success).toBe(true)
    const dispatch = vi.fn()
    await expect(runOriginalMissionStart(extended, policy, dispatch)).rejects.toThrow()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('rejects external leases even though inspection accepts them', async () => {
    const input = { ...request(), lease_token: 'external-lease' }
    expect(originalMissionStartSchema.safeParse(input).success).toBe(true)
    const dispatch = vi.fn()
    await expect(runOriginalMissionStart(input, policy, dispatch)).rejects.toThrow(/lease/)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('preserves default worker and explicit node attempts in a valid provider request', async () => {
    const base = request()
    const input = { ...base, plan: { nodes: [{ ...base.plan.nodes[0], max_attempts: 3 }, base.plan.nodes[1]] } }
    const dispatch = vi.fn(async value => value)
    const result = await runOriginalMissionStart(input, policy, dispatch)
    expect(dispatch).toHaveBeenCalledOnce()
    expect(result.plan.nodes[0]).toMatchObject({ role: 'worker', executor: 'delegate', max_attempts: 3 })
  })
})
