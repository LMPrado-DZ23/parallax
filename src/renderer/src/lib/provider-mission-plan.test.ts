import { describe, expect, it } from 'vitest'
import type { Dz23ProviderMissionTargetRequest } from '../../../shared/bridge'
import { buildProviderMissionPlan } from './provider-mission-plan'
import type { ProviderMissionPlanNode } from './provider-mission-plan'

const target = (providerId: string, model: string): Dz23ProviderMissionTargetRequest => ({
  providerId, model, baseURL: `https://${providerId}.example/v1`, authSource: 'key',
  inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 1,
})
const worker = (id: string, targetIndex: number, dependsOn: string[] = []): ProviderMissionPlanNode => ({
  id, title: id, role: 'worker', taskType: 'code', prompt: '', targetIndex, dependsOn,
})
const reviewer: ProviderMissionPlanNode = {
  id: 'review', title: 'Independent review', role: 'reviewer', taskType: 'review', prompt: '', targetIndex: 1,
  dependsOn: ['work'],
}
type PlanInput = Parameters<typeof buildProviderMissionPlan>[0]
const base = (): PlanInput => ({
  nodes: [worker('work', 0), reviewer],
  targets: [target('openai', 'model-a'), target('anthropic', 'model-b')] as [Dz23ProviderMissionTargetRequest, Dz23ProviderMissionTargetRequest],
  routingMode: 'manual' as const,
  goal: 'Complete the task',
  acceptance: 'Meet acceptance criteria',
})

describe('buildProviderMissionPlan', () => {
  it('routes separate workers and reviewers across more than two authorized models', () => {
    const input = base()
    input.targets.push(target('deepseek', 'model-c'))
    input.nodes = [worker('work', 0), {...worker('second', 2)}, {...reviewer, dependsOn: ['work', 'second']}]
    expect(buildProviderMissionPlan(input).map(node => node.target)).toEqual([
      'openai:model-a', 'deepseek:model-c', 'anthropic:model-b',
    ])
  })

  it('rejects duplicate, out-of-range and unused manual destinations', () => {
    const duplicate = base()
    duplicate.targets.push(target('openai', 'model-a'))
    expect(() => buildProviderMissionPlan(duplicate)).toThrow(/distintos/i)
    const invalid = base()
    invalid.nodes[0] = {...invalid.nodes[0], targetIndex: 9}
    expect(() => buildProviderMissionPlan(invalid)).toThrow(/destinos válidos/i)
    const unused = base()
    unused.targets.push(target('deepseek', 'model-c'))
    expect(() => buildProviderMissionPlan(unused)).toThrow(/atribua cada destino/i)
  })

  it('preserves a valid default executor and independent-review DAG', () => {
    const plan = buildProviderMissionPlan(base())
    expect(plan).toMatchObject([
      {id: 'work', target: 'openai:model-a', prompt: 'Complete the task', depends_on: []},
      {id: 'review', target: 'anthropic:model-b', prompt: 'Revise de forma independente o resultado. Critério de aceite: Meet acceptance criteria', depends_on: ['work']},
    ])
  })

  it('maps added stages and dependencies without changing target authority', () => {
    const input = base()
    input.nodes = [worker('work', 0), worker('qa-check', 0, ['work']), {...reviewer, dependsOn: ['work', 'qa-check']}]
    const plan = buildProviderMissionPlan(input)
    expect(plan).toHaveLength(3)
    expect(plan[1]).toMatchObject({id: 'qa-check', target: 'openai:model-a', depends_on: ['work']})
    expect(plan[2].depends_on).toEqual(['work', 'qa-check'])
  })

  it('rejects a reviewer assigned to its work destination', () => {
    const input = base()
    input.nodes[1] = {...reviewer, targetIndex: 0}
    expect(() => buildProviderMissionPlan(input)).toThrow(/outro destino autorizado/i)
  })

  it('rejects a reviewer sharing a destination with a transitive ancestor', () => {
    const input = base()
    input.targets.push(target('deepseek', 'model-c'))
    // The immediate dependency differs, but its ancestor shares the reviewer target.
    input.nodes = [worker('first', 1), worker('work', 0, ['first']),
      {...reviewer, dependsOn: ['work']},
      {...reviewer, id:'other-review', targetIndex:2, dependsOn:['first']}]
    expect(() => buildProviderMissionPlan(input)).toThrow(/antecedentes/i)
  })

  it('rejects unreviewed work and mixed reviewer dependencies', () => {
    const uncovered = base()
    uncovered.nodes.push(worker('other', 0))
    expect(() => buildProviderMissionPlan(uncovered)).toThrow(/cada etapa.*auditoria/i)
    const mixed = base()
    mixed.nodes.push(worker('other', 1))
    mixed.nodes[1] = {...reviewer, dependsOn: ['work', 'other']}
    expect(() => buildProviderMissionPlan(mixed)).toThrow(/outro destino/i)
  })

  it('rejects cycles and unknown dependencies', () => {
    const cycle = base()
    cycle.nodes[0] = worker('work', 0, ['review'])
    expect(() => buildProviderMissionPlan(cycle)).toThrow(/cíclicas/i)
    const unknown = base()
    unknown.nodes[1] = {...reviewer, dependsOn: ['missing']}
    expect(() => buildProviderMissionPlan(unknown)).toThrow(/etapas existentes/i)
  })

  it('requires both executor work and an independent reviewer', () => {
    const input = base()
    input.nodes = [worker('work', 0), worker('second-work', 1)]
    expect(() => buildProviderMissionPlan(input)).toThrow(/auditor independente/i)
  })

  it('uses the objective fallback for intentionally empty node instructions', () => {
    const plan = buildProviderMissionPlan(base())
    expect(plan[0].prompt).toBe('Complete the task')
  })

  it('uses only supported adaptive task classes and leaves route selection to the runtime', () => {
    const input = base()
    input.routingMode = 'adaptive'
    input.nodes[1] = {...reviewer, targetIndex: 0}
    expect(buildProviderMissionPlan(input).map(node => node.target)).toEqual(['auto', 'auto'])
    input.nodes[0] = {...worker('work', 0), role: 'architect', taskType: 'design'}
    expect(buildProviderMissionPlan(input)[0]).toMatchObject({role:'architect',task_type:'design',target:'auto'})
    input.nodes[1] = {...reviewer, taskType:'design'}
    expect(() => buildProviderMissionPlan(input)).toThrow(/review.*auditores/i)
  })
})
