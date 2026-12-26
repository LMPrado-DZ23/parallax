import type { Dz23ProviderMissionTargetRequest } from '../../../shared/bridge'
import { missionReviewAncestors } from '../../../shared/mission-review-ancestors'

export type ProviderMissionPlanRole = 'worker' | 'architect' | 'backend' | 'frontend' | 'security' | 'qa' | 'devops' | 'reviewer'
export type ProviderMissionTaskType = 'general' | 'code' | 'review' | 'design' | 'security' | 'testing' | 'ops' | 'summary'
export type ProviderMissionPlanNode = {
  id: string
  title: string
  role: ProviderMissionPlanRole
  taskType: ProviderMissionTaskType
  prompt: string
  targetIndex: number
  dependsOn: string[]
}

type ProviderMissionTargets = Dz23ProviderMissionTargetRequest[]
type ProviderMissionWireNode = {
  id: string
  title: string
  role: ProviderMissionPlanRole
  task_type: ProviderMissionTaskType
  executor: 'delegate'
  prompt: string
  target: string
  depends_on: string[]
  max_attempts: 1
}

export function buildProviderMissionPlan(input: {
  nodes: ProviderMissionPlanNode[]
  targets: ProviderMissionTargets
  routingMode: 'manual' | 'adaptive'
  goal: string
  acceptance: string
}): ProviderMissionWireNode[] {
  const {nodes, targets, routingMode} = input
  if (targets.length < 2 || targets.length > 7 || nodes.some(node => !Number.isInteger(node.targetIndex) || node.targetIndex < 0 || node.targetIndex >= targets.length)) throw new TypeError('Selecione de 2 a 7 destinos válidos para o plano.')
  if (nodes.length < 2 || nodes.length > 30) throw new TypeError('O plano precisa conter entre 2 e 30 etapas.')
  const byId = new Map<string, ProviderMissionPlanNode>()
  for (const node of nodes) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(node.id) || byId.has(node.id)
        || !node.title.trim() || node.title.length > 200 || node.prompt.length > 32_000) {
      throw new TypeError('Cada etapa precisa de identificador e título válidos; a instrução não pode exceder 32.000 caracteres.')
    }
    byId.set(node.id, node)
  }
  for (const node of nodes) {
    if (new Set(node.dependsOn).size !== node.dependsOn.length
        || node.dependsOn.some(id => id === node.id || !byId.has(id))) {
      throw new TypeError('As dependências precisam apontar uma única vez para outras etapas existentes.')
    }
  }
  const workers = nodes.filter(node => node.role !== 'reviewer')
  const reviewers = nodes.filter(node => node.role === 'reviewer')
  if (!workers.length || !reviewers.length) throw new TypeError('Inclua trabalho de execução e ao menos um auditor independente.')
  if (routingMode === 'adaptive' && nodes.some(node => node.role === 'reviewer' && node.taskType !== 'review')) {
    throw new TypeError('A rota adaptativa exige task_type review para auditores independentes.')
  }
  if (reviewers.some(reviewer => !reviewer.dependsOn.length || reviewer.dependsOn.some(id => {
    const work = byId.get(id)
    return !work || work.role === 'reviewer' || (routingMode === 'manual' && work.targetIndex === reviewer.targetIndex)
  }))) {
    throw new TypeError('Cada auditor precisa depender de trabalho de outro destino autorizado.')
  }
  const reviewed = new Set(reviewers.flatMap(reviewer => reviewer.dependsOn))
  if (workers.some(worker => !reviewed.has(worker.id))) {
    throw new TypeError('Cada etapa de execução precisa de auditoria independente.')
  }

  const dependents = new Map(nodes.map(node => [node.id, [] as string[]]))
  const indegree = new Map(nodes.map(node => [node.id, node.dependsOn.length]))
  for (const node of nodes) for (const dependency of node.dependsOn) dependents.get(dependency)!.push(node.id)
  const ready = nodes.filter(node => indegree.get(node.id) === 0).map(node => node.id)
  let visited = 0
  while (ready.length) {
    const id = ready.shift()!
    visited++
    for (const dependent of dependents.get(id)!) {
      indegree.set(dependent, indegree.get(dependent)! - 1)
      if (indegree.get(dependent) === 0) ready.push(dependent)
    }
  }
  if (visited !== nodes.length) throw new TypeError('O plano contém dependências cíclicas.')

  const reviewGraph = new Map(nodes.map(node => [node.id, {depends_on: node.dependsOn}]))
  if (routingMode === 'manual' && reviewers.some(reviewer =>
    [...missionReviewAncestors(reviewer.dependsOn, reviewGraph)].some(id => byId.get(id)?.targetIndex === reviewer.targetIndex))) {
    throw new TypeError('O auditor precisa usar um destino diferente de todas as etapas antecedentes.')
  }

  const targetIds = targets.map(target => `${target.providerId}:${target.model.trim()}`)
  if (new Set(targetIds).size !== targetIds.length) throw new TypeError('Escolha destinos distintos para execução e revisão independente.')
  if (routingMode === 'manual' && targetIds.some(target => !nodes.some(node => targetIds[node.targetIndex] === target))) {
    throw new TypeError('Atribua cada destino autorizado a pelo menos uma etapa do plano.')
  }

  return nodes.map(node => ({
    id: node.id,
    title: node.title.trim(),
    role: node.role,
    task_type: node.taskType,
    executor: 'delegate',
    prompt: node.prompt.trim() || (node.role === 'reviewer'
      ? `Revise de forma independente o resultado. Critério de aceite: ${input.acceptance.trim() || input.goal.trim()}`
      : input.goal.trim()),
    target: routingMode === 'adaptive' ? 'auto' : targetIds[node.targetIndex],
    depends_on: [...node.dependsOn],
    max_attempts: 1,
  }))
}
