import { createHash } from 'node:crypto'
import { missionReviewAncestors } from '../shared/mission-review-ancestors'
import { MISSION_TASK_TYPES, missionTaskType, type MissionComplexity, type MissionTaskType } from '../shared/mission-task-types'
import { assertMissionOutputSchema } from './dz23-mission-output-schema'
import { validateDz23ProviderVerificationRequest } from './dz23-provider-verification-consent'
import type { Dz23MissionBudget } from './dz23-runtime'
import type { MissionProviderTarget } from './dz23-provider-gateway'

const MISSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const ROLES = new Set(['worker', 'architect', 'backend', 'frontend', 'security', 'qa', 'devops', 'reviewer'])
const TASK_TYPES = new Set(['general', 'code', 'review', 'design', 'security', 'testing', 'ops', 'summary'])
const TARGET_KEYS = new Set(['providerId', 'model', 'baseURL', 'authSource', 'inputPricePerMillionUsd', 'outputPricePerMillionUsd', 'complexityByTaskType'])
const REQUEST_KEYS = new Set(['project_id', 'mission_id', 'goal', 'acceptance_criteria', 'plan', 'targets', 'dailyLimitUsd', 'callLimitUsd', 'maxCalls', 'routingMode', 'routingDisclosure'])
const NODE_KEYS = new Set(['id', 'title', 'role', 'prompt', 'task_type', 'executor', 'target', 'output_schema', 'depends_on', 'max_attempts'])

export interface Dz23PricedMissionTarget extends MissionProviderTarget {
  inputPricePerMillionUsd: number
  outputPricePerMillionUsd: number
  complexityByTaskType?: MissionComplexity
}

export interface Dz23ProviderMissionStartRequest {
  project_id: string
  mission_id: string
  goal: string
  acceptance_criteria?: string[]
  plan: {nodes: Array<Record<string, unknown>>}
  targets: Dz23PricedMissionTarget[]
  dailyLimitUsd: number
  callLimitUsd: number
  maxCalls: number
  routingMode?: 'manual' | 'adaptive'
  routingDisclosure?: MissionRoutingDisclosure
}

const ROUTING_STRATEGIES = ['first', 'round_robin', 'provider_diversity', 'model_diversity', 'cost_optimized', 'latency_optimized'] as const
type RoutingStrategy = typeof ROUTING_STRATEGIES[number]
export interface MissionRoutingDisclosure {
  requested: RoutingStrategy
  effective: RoutingStrategy
  distinctProviders: number
  distinctModels: number
  warnings: string[]
}

export interface ValidatedDz23ProviderMissionStart {
  mission: Omit<Dz23ProviderMissionStartRequest, 'targets' | 'dailyLimitUsd' | 'callLimitUsd' | 'maxCalls' | 'routingMode' | 'routingDisclosure'>
  targets: MissionProviderTarget[]
  budget: Dz23MissionBudget
  maxCalls: number
  routingMode: 'manual' | 'adaptive'
  routingDisclosure?: MissionRoutingDisclosure
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOnlyKeys(value: Record<string, unknown>, keys: Set<string>): boolean {
  return Object.keys(value).every(key => keys.has(key))
}

function nonEmptyText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function consentTitle(value: string): string {
  return Array.from(value, character => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127 ? ' ' : character
  }).join('').replace(/\s+/g, ' ').slice(0, 160)
}

/** Validate a renderer request before consent or any credential/gateway access. */
export function validateDz23ProviderMissionStart(value: unknown): ValidatedDz23ProviderMissionStart {
  if (!record(value) || !hasOnlyKeys(value, REQUEST_KEYS)
      || typeof value.project_id !== 'string' || !/^parallax-[a-f0-9]{32}$/.test(value.project_id)
      || typeof value.mission_id !== 'string' || !MISSION_ID.test(value.mission_id)
      || !nonEmptyText(value.goal, 8000)
      || !record(value.plan) || !hasOnlyKeys(value.plan, new Set(['nodes'])) || !Array.isArray(value.plan.nodes)
      || !Array.isArray(value.targets) || value.targets.length < 2 || value.targets.length > 7
      || (value.routingMode !== undefined && value.routingMode !== 'manual' && value.routingMode !== 'adaptive')
      || !Number.isFinite(value.dailyLimitUsd) || (value.dailyLimitUsd as number) <= 0 || (value.dailyLimitUsd as number) > 0.10
      || !Number.isFinite(value.callLimitUsd) || (value.callLimitUsd as number) <= 0 || (value.callLimitUsd as number) > (value.dailyLimitUsd as number)
      || !Number.isSafeInteger(value.maxCalls) || (value.maxCalls as number) < 1 || (value.maxCalls as number) > 100
      || (value.acceptance_criteria !== undefined && (!Array.isArray(value.acceptance_criteria)
        || value.acceptance_criteria.length > 32 || value.acceptance_criteria.some(item => !nonEmptyText(item, 2000))))) {
    throw new TypeError('A bounded provider mission, plan, target list, and explicit budget are required')
  }

  const routingMode = (value.routingMode ?? 'manual') as 'manual' | 'adaptive'
  let routingDisclosure: MissionRoutingDisclosure | undefined
  if (value.routingDisclosure !== undefined) {
    const d = value.routingDisclosure
    if (routingMode !== 'manual' || !record(d) ||
        !hasOnlyKeys(d, new Set(['requested', 'effective', 'distinctProviders', 'distinctModels', 'warnings'])) ||
        !ROUTING_STRATEGIES.includes(d.requested as RoutingStrategy) || !ROUTING_STRATEGIES.includes(d.effective as RoutingStrategy) ||
        !Number.isSafeInteger(d.distinctProviders) || (d.distinctProviders as number) < 1 || (d.distinctProviders as number) > 7 ||
        !Number.isSafeInteger(d.distinctModels) || (d.distinctModels as number) < 1 || (d.distinctModels as number) > 7 ||
        !Array.isArray(d.warnings) || d.warnings.length > 10 || d.warnings.some(w => !nonEmptyText(w, 300))) {
      throw new TypeError('Invalid mission routing disclosure')
    }
    routingDisclosure = {requested: d.requested as RoutingStrategy, effective: d.effective as RoutingStrategy,
      distinctProviders: d.distinctProviders as number, distinctModels: d.distinctModels as number, warnings: [...d.warnings] as string[]}
  }
  const targets = value.targets.map((target): Dz23PricedMissionTarget => {
    if (!record(target) || !hasOnlyKeys(target, TARGET_KEYS)) throw new TypeError('Mission target contains unsupported fields')
    if (typeof target.inputPricePerMillionUsd !== 'number' || target.inputPricePerMillionUsd <= 0
        || typeof target.outputPricePerMillionUsd !== 'number' || target.outputPricePerMillionUsd <= 0) {
      throw new TypeError('Provider mission rates must be positive user-supplied estimates; zero rates are not accepted')
    }
    const validated = validateDz23ProviderVerificationRequest({
      providerId: target.providerId,
      model: target.model,
      baseURL: target.baseURL,
      inputPricePerMillionUsd: target.inputPricePerMillionUsd,
      outputPricePerMillionUsd: target.outputPricePerMillionUsd,
    })
    if (target.authSource !== 'key' && target.authSource !== 'oauth') throw new TypeError('Mission target requires an explicit API key or OAuth credential source')
    let complexityByTaskType: Dz23PricedMissionTarget['complexityByTaskType']
    if (target.complexityByTaskType !== undefined) {
      if (!record(target.complexityByTaskType) || Object.keys(target.complexityByTaskType).some(key => !MISSION_TASK_TYPES.includes(key as MissionTaskType))) {
        throw new TypeError('Mission routing capabilities must contain only supported task types')
      }
      complexityByTaskType = {}
      for (const taskType of MISSION_TASK_TYPES) {
        const levels = target.complexityByTaskType[taskType]
        if (levels === undefined) continue
        if (!Array.isArray(levels) || levels.length < 1 || levels.length > 4
            || levels.some(level => !Number.isInteger(level) || level < 1 || level > 4)
            || new Set(levels).size !== levels.length) {
          throw new TypeError('Mission routing complexity levels must be unique integers from 1 to 4')
        }
        complexityByTaskType[taskType] = [...levels] as Array<1 | 2 | 3 | 4>
      }
    }
    return {...validated, authSource: target.authSource,
      ...(complexityByTaskType ? {complexityByTaskType} : {})}
  })
  const targetPairs = new Set(targets.map(target => `${target.providerId}:${target.model}`))
  if (targetPairs.size !== targets.length) throw new TypeError('Mission targets must be unique provider/model pairs')

  const nodes = value.plan.nodes
  if (nodes.length < 2 || nodes.length > 30) throw new TypeError('Provider mission plans require 2-30 nodes')
  const nodeById = new Map<string, Record<string, unknown>>()
  for (const candidate of nodes) {
    if (!record(candidate) || !hasOnlyKeys(candidate, NODE_KEYS)
        || typeof candidate.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(candidate.id)
        || nodeById.has(candidate.id) || !nonEmptyText(candidate.prompt, 32_000)
        || (candidate.title !== undefined && !nonEmptyText(candidate.title, 200))
        || (candidate.role !== undefined && (typeof candidate.role !== 'string' || !ROLES.has(candidate.role)))
        || (candidate.task_type !== undefined && (typeof candidate.task_type !== 'string' || !TASK_TYPES.has(candidate.task_type)))
        || (candidate.executor !== undefined && candidate.executor !== 'delegate')
        || typeof candidate.target !== 'string' || (routingMode === 'adaptive' ? candidate.target !== 'auto' : !targetPairs.has(candidate.target))
        || (candidate.depends_on !== undefined && (!Array.isArray(candidate.depends_on) || candidate.depends_on.length > 30
          || candidate.depends_on.some(id => typeof id !== 'string' || id.length > 64)))
        || (candidate.max_attempts !== undefined && (!Number.isSafeInteger(candidate.max_attempts)
          || (candidate.max_attempts as number) < 1 || (candidate.max_attempts as number) > 3))) {
      throw new TypeError('Provider mission plan node is malformed or selects an unauthorized target')
    }
    if (candidate.output_schema !== undefined) assertMissionOutputSchema(candidate.output_schema)
    nodeById.set(candidate.id, candidate)
  }

  const reviewers = nodes.filter(node => node.role === 'reviewer')
  const executors = nodes.filter(node => node.role !== 'reviewer')
  if (!executors.length || !reviewers.length) throw new TypeError('Provider mission requires executor work and a separate reviewer')
  for (const reviewer of reviewers) {
    const dependencies = reviewer.depends_on
    if (!Array.isArray(dependencies) || dependencies.length === 0) {
      throw new TypeError('Every reviewer must depend on work from a different provider/model target')
    }
    if (dependencies.some((id: unknown) => typeof id !== 'string' || !nodeById.has(id) || nodeById.get(id)?.role === 'reviewer'
        || (routingMode === 'manual' && nodeById.get(id)?.target === reviewer.target))
        || !dependencies.some((id: unknown) => typeof id === 'string' && nodeById.get(id)?.role !== 'reviewer')) {
      throw new TypeError('Every reviewer must depend on work from a different provider/model target')
    }
  }
  const dependents = new Map(nodes.map(node => [node.id as string, [] as string[]]))
  const indegree = new Map<string, number>()
  for (const node of nodes) {
    const dependencies = (node.depends_on ?? []) as string[]
    if (new Set(dependencies).size !== dependencies.length || dependencies.some(id => id === node.id || !nodeById.has(id))) {
      throw new TypeError('Provider mission dependencies must be unique references to other plan nodes')
    }
    indegree.set(node.id as string, dependencies.length)
    for (const dependency of dependencies) dependents.get(dependency)!.push(node.id as string)
  }
  const ready = nodes.filter(node => indegree.get(node.id as string) === 0).map(node => node.id as string)
  let visited = 0
  while (ready.length) {
    const id = ready.shift()!
    visited++
    for (const dependent of dependents.get(id)!) {
      indegree.set(dependent, indegree.get(dependent)! - 1)
      if (indegree.get(dependent) === 0) ready.push(dependent)
    }
  }
  if (visited !== nodes.length) throw new TypeError('Provider mission plan must be an acyclic dependency graph')
  if (routingMode === 'manual' && reviewers.some(reviewer =>
    [...missionReviewAncestors(reviewer.depends_on as string[], nodeById)].some(id => nodeById.get(id)?.target === reviewer.target))) {
    throw new TypeError('Every reviewer must differ from all ancestor targets')
  }
  const reviewed = new Set(reviewers.flatMap(reviewer => Array.isArray(reviewer.depends_on) ? reviewer.depends_on : []))
  if (executors.some(executor => !reviewed.has(executor.id))) {
    throw new TypeError('Every provider mission executor must have independent reviewer coverage')
  }
  if (routingMode === 'manual') {
    const plannedTargets = new Set(nodes.map(node => node.target as string))
    if (plannedTargets.size !== targetPairs.size || [...targetPairs].some(target => !plannedTargets.has(target))) {
      throw new TypeError('Every authorized mission target must appear in the plan')
    }
    if (routingDisclosure && (
      routingDisclosure.distinctProviders !== new Set(targets.map(t => t.providerId)).size ||
      routingDisclosure.distinctModels !== new Set(targets.map(t => t.model)).size
    )) throw new TypeError('Mission routing disclosure does not match planned targets')
  } else {
    const eligibleFor = (taskType: MissionTaskType) => targets.filter(target => target.complexityByTaskType?.[taskType]?.length)
    if (reviewers.some(node => missionTaskType(node.role, node.task_type) !== 'review')
        || nodes.some(node => !eligibleFor(missionTaskType(node.role, node.task_type)).length)
        || eligibleFor('review').length < 2) {
      throw new TypeError('Adaptive missions require declared candidates for every task type and two distinct review candidates')
    }
  }

  const pricedTargets = targets.map(({providerId, model, inputPricePerMillionUsd, outputPricePerMillionUsd, complexityByTaskType}) => ({
    providerId, model, inputPricePerMillionUsd, outputPricePerMillionUsd, ...(complexityByTaskType ? {complexityByTaskType} : {}),
  }))
  const mission = {
    project_id: value.project_id,
    mission_id: value.mission_id,
    goal: value.goal,
    ...(value.acceptance_criteria === undefined ? {} : {acceptance_criteria: [...value.acceptance_criteria] as string[]}),
    plan: {nodes: structuredClone(nodes)},
  }
  return {
    mission,
    targets: targets.map(({providerId, model, baseURL, authSource}) => ({providerId, model, baseURL, authSource})),
    budget: {targets: pricedTargets, dailyLimitUsd: value.dailyLimitUsd as number, callLimitUsd: value.callLimitUsd as number,
      ...(routingMode === 'adaptive' ? {routingMode} : {})},
    maxCalls: value.maxCalls as number,
    routingMode,
    ...(routingDisclosure ? {routingDisclosure} : {}),
  }
}

/** Stable request identity lets MCP retries reconcile one provider mission instead of duplicating paid work. */
export function deriveDz23McpProviderMissionId(requestId: string, value: unknown): string {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)) {
    throw new TypeError('MCP provider mission requires a valid request_id UUID')
  }
  const validated = validateDz23ProviderMissionStart({...value as Record<string, unknown>, mission_id: 'mcp-pending'})
  const digestInput = [requestId, validated.mission.project_id, validated.mission.goal,
    validated.mission.acceptance_criteria ?? [], validated.mission.plan.nodes, validated.targets,
    validated.budget, validated.maxCalls, validated.routingMode,
    ...(validated.routingDisclosure ? [validated.routingDisclosure] : [])]
  const digest = createHash('sha256').update(JSON.stringify(digestInput)).digest('hex').slice(0, 32)
  return `mcp-${digest}`
}

/** Disclosure is deliberately explicit: runtime accounting limits are not provider invoice caps. */
export function dz23ProviderMissionConsent(value: ValidatedDz23ProviderMissionStart): {message: string; detail: string} {
  const targetList = value.targets.map(target => `${target.providerId}:${target.model} — destino ${target.baseURL} (${target.authSource === 'oauth' ? 'OAuth' : 'API key'})`)
  const providerText = targetList.join('\n')
  const rateText = value.budget.targets.map(target =>
    `${target.providerId}:${target.model} — entrada US$ ${target.inputPricePerMillionUsd}/1M tokens; saída US$ ${target.outputPricePerMillionUsd}/1M tokens`).join('\n')
  const nodeRoutes = value.mission.plan.nodes.map(node =>
    `${consentTitle(String(node.id))} (${consentTitle(String(node.role ?? 'worker'))}) → ${consentTitle(String(node.target))}`).join('\n')
  return {
    message: `Autorizar a missão “${consentTitle(value.mission.goal)}”?`,
    detail: [
      'Esta missão enviará contexto do projeto e das tarefas aos provedores e modelos selecionados.',
      `Destinos e credenciais escolhidos:\n${providerText}`,
      ...(value.routingMode === 'manual' ? [`Rota de cada tarefa:\n${nodeRoutes}`] : []),
      ...(value.routingDisclosure ? [
        `Planejamento de roteamento: solicitado ${value.routingDisclosure.requested}, efetivo ${value.routingDisclosure.effective}. Provedores distintos nas rotas das tarefas: ${value.routingDisclosure.distinctProviders}. Modelos distintos: ${value.routingDisclosure.distinctModels}.`,
        ...value.routingDisclosure.warnings.map(warning => `Aviso de roteamento: ${consentTitle(warning)}`),
      ] : []),
      `Tarifas informadas:\n${rateText}`,
      ...(value.routingMode === 'adaptive' ? ['Modo adaptativo: as tarefas serão roteadas apenas entre os destinos listados e autorizados, segundo a complexidade estimada, os níveis de capacidade que você declarou, a verificação de inferência existente e os tetos locais. Identidade e capacidade declaradas não são prova de qualidade, e os tetos não limitam a fatura do provedor. Após falha comprovada sem efeito, uma rota elegível de maior capacidade pode ser tentada uma vez. Resultados incertos exigem reconciliação.'] : []),
      `Limite contábil local por chamada: US$ ${value.budget.callLimitUsd}; por dia: US$ ${value.budget.dailyLimitUsd}; máximo de chamadas no gateway desta missão: ${value.maxCalls}.`,
      'Os limites locais usam as tarifas informadas e o uso retornado pelo runtime. Eles não limitam nem garantem a fatura do provedor; tarifas, tokens faturados e encargos podem diferir. A missão não terá retry automático de um início cujo resultado seja incerto.',
    ].join('\n\n'),
  }
}

/** Keep validation and owner consent in front of gateway and runtime startup. */
export async function runDz23ProviderMissionAfterConsent<T>(value: unknown,
  showConsent: (disclosure: {message: string; detail: string}) => Promise<boolean>,
  execute: (request: ValidatedDz23ProviderMissionStart) => Promise<T>): Promise<{status: 'cancelled'} | {status: 'started'; result: T}> {
  const request = validateDz23ProviderMissionStart(value)
  const disclosure = dz23ProviderMissionConsent(request)
  if (!await showConsent(disclosure)) return {status: 'cancelled'}
  return {status: 'started', result: await execute(request)}
}
