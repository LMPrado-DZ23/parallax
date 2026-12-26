import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { originalMissionPolicySchema } from '../shared/original-mission-policy'
import { adaptOriginalMissionStart } from './dz23-original-mission-start'
import { createOriginalMissionStart } from './dz23-original-mission-route'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'
import { missionStartIntentHash } from './dz23-mission-runtime-session'
import { validateDz23ProviderMissionStart } from './dz23-mission-consent'

const projectId = 'parallax-0123456789abcdef0123456789abcdef'
const policy = originalMissionPolicySchema.parse({
  planWhenMissing: 'single_worker_review' as const,
  executorTarget: 'openai:worker', reviewerTarget: 'anthropic:reviewer',
  targets: [
    { providerId: 'openai', model: 'worker', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
    { providerId: 'anthropic', model: 'reviewer', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth', inputPricePerMillionUsd: 3, outputPricePerMillionUsd: 4 },
  ],
  dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 10,
})
const request = { project_id: projectId, mission_id: 'mission-one', goal: 'Implement change', acceptance_criteria: ['Review tests'], idempotency_key: 'original-key-001' }
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

describe('original mission without a supplied plan', () => {
  it('requires explicit policy and distinct authorized targets', () => {
    expect(originalMissionPolicySchema.parse(policy).planWhenMissing).toBe('single_worker_review')
    const { planWhenMissing: _optIn, ...withoutOptIn } = policy
    expect(() => adaptOriginalMissionStart(request, { ...withoutOptIn, projectId })).toThrow(/planWhenMissing/)
    expect(() => adaptOriginalMissionStart(request, { ...policy, projectId, reviewerTarget: policy.executorTarget })).toThrow(/distinct target/)
  })

  it('creates a stable worker/reviewer DAG and preserves the budget and acceptance criteria', () => {
    const adapted = adaptOriginalMissionStart(request, { ...policy, projectId })
    expect(adapted.plan.nodes).toMatchObject([
      { id: 'work', role: 'worker', target: policy.executorTarget },
      { id: 'review', role: 'reviewer', target: policy.reviewerTarget, depends_on: ['work'] },
    ])
    expect(adapted.acceptance_criteria).toEqual(request.acceptance_criteria)
    expect(adapted.dailyLimitUsd).toBe(policy.dailyLimitUsd)
    expect(adaptOriginalMissionStart(request, { ...policy, projectId })).toEqual(adapted)
  })

  it('rejects unsupported resume requests before dispatch', async () => {
    const start = vi.fn(async () => ({ status: 'cancelled' as const }))
    const route = createOriginalMissionStart({ resolveState: async () => ({ projectId, stateDir: tmpdir() }), start })
    await expect(route({ ...request, resume_plan: true }, policy)).rejects.toThrow(/native resume/)
    expect(start).not.toHaveBeenCalled()
  })

  it('replays an admitted identical request without dispatching again', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-no-plan-')); roots.push(root)
    const store = new Dz23MissionIntentStore(root, projectId)
    const jobId = 'job-01234567-89ab-cdef-0123-456789abcdef'
    const start = vi.fn(async (adapted: Parameters<typeof validateDz23ProviderMissionStart>[0], id: string, _signal: AbortSignal, binding: string, key?: string) => {
      const hash = missionStartIntentHash(validateDz23ProviderMissionStart(adapted).mission, binding)
      await store.prepare(id, hash, key)
      await store.admit(id, hash, jobId, 'queued')
      return { status: 'started' as const, project_id: projectId, mission_id: id, job_id: jobId, job_status: 'queued' }
    })
    const route = createOriginalMissionStart({ resolveState: async () => ({ projectId, stateDir: root }), start })
    const first = await route(request, policy)
    expect(await route(request, policy)).toEqual(first)
    expect(start).toHaveBeenCalledOnce()
    await expect(route({ ...request, goal: 'Changed' }, policy)).rejects.toThrow(/conflict/)
  })
})
