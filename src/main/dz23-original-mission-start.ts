import { z } from 'zod'
import { originalMissionStartSchema } from '../mcp/mission-start-analysis'
import { validateDz23ProviderMissionStart, type Dz23ProviderMissionStartRequest, type MissionRoutingDisclosure } from './dz23-mission-consent'
// @ts-expect-error The embedded runtime exports its JavaScript routing implementation.
import { planRouting } from '../../integrations/agents-runtime/src/routing.js'

const id = z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/)
const role = z.enum(['worker', 'architect', 'backend', 'frontend', 'security', 'qa', 'devops', 'reviewer'])
const node = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  title: z.string().max(200).optional(),
  role: role.default('worker'),
  prompt: z.string().min(1).max(32000).regex(/\S/),
  task_type: z.enum(['general', 'code', 'review', 'design', 'security', 'testing', 'ops', 'summary']).optional(),
  output_schema: z.unknown().optional(),
  depends_on: z.array(z.string().max(64)).max(30).optional(),
  max_attempts: z.number().int().min(1).max(3).optional(),
}).strict()

// Deliberately closed subset of the original contract. Unsupported fields fail
// validation before any consent, credential access or runtime startup.
const original = originalMissionStartSchema.extend({
  project_id: id,
  mission_id: id,
  acceptance_criteria: z.array(z.string().min(1).max(2000).regex(/\S/)).max(32).optional(),
}).strict()

/** Explicit caller policy, validated and disclosed before any provider dispatch. */
export type OriginalMissionProviderPolicy = Pick<Dz23ProviderMissionStartRequest,
  'targets' | 'dailyLimitUsd' | 'callLimitUsd' | 'maxCalls'> & {
  projectId: string
  routingMode?: 'manual' | 'adaptive'
  planWhenMissing?: 'single_worker_review'
  executorTarget: string
  reviewerTarget: string
  targetByNode?: Record<string, string>
}

export function adaptOriginalMissionStart(input: unknown, policy: OriginalMissionProviderPolicy): Dz23ProviderMissionStartRequest {
  const request = original.parse(input)
  if (request.lease_token !== undefined) throw new Error('Original external lease semantics are unsupported by provider missions')
  if (request.plan && request.plan.nodes.length < 2) throw new Error('Original provider mission requires at least two nodes')
  // The provider route cannot execute local ACP or CLI nodes. Parse each node
  // against the provider subset before applying defaults or dispatching.
  const providerNodes = request.plan?.nodes.map(value => node.parse(value))
  if (request.project_id !== policy.projectId) {
    throw new Error('Original mission project or independent targets are not authorized')
  }
  // Native provider missions do not expose resume_plan or caller-owned leases.
  // Identical retries use the existing durable intent, without restarting work.
  if (request.resume_plan) throw new Error('Original plan resume requires a supported native resume route')
  if (!request.plan && policy.planWhenMissing !== 'single_worker_review') {
    throw new Error('Original mission without a plan requires an explicit planWhenMissing policy')
  }
  // These original fields govern the swarm loop. For a pinned DAG only
  // declarations consistent with its actual nodes and scheduling are accepted.
  if (!request.plan && (request.roles !== undefined || request.routing_strategy !== undefined || request.max_iterations !== undefined)) {
    throw new Error('Original swarm options require an explicit DAG')
  }
  if (request.plan) {
    const declared = new Set(providerNodes!.map(node => node.role).filter(value => value !== 'worker'))
    if (request.roles !== undefined && (!request.roles.length || new Set(request.roles).size !== request.roles.length ||
        request.roles.length !== declared.size || request.roles.some(value => !declared.has(value)))) {
      throw new Error('Original roles must match the distinct non-worker DAG roles')
    }
    if (request.max_iterations !== undefined && request.max_iterations !== request.plan.nodes.length) {
      throw new Error('Original max_iterations must equal the DAG node count')
    }
  }
  const nodes: z.infer<typeof node>[] = providerNodes ?? [
    { id: 'work', role: 'worker' as const, prompt: `Execute the mission goal:\n${request.goal}` },
    { id: 'review', role: 'reviewer' as const, prompt: `Independently review the worker's result against the mission goal and acceptance criteria.\n${request.goal}`, depends_on: ['work'] },
  ]
  const byId = new Map(nodes.map(node => [node.id, node]))
  const workers = nodes.filter(node => node.role !== 'reviewer')
  const reviewers = nodes.filter(node => node.role === 'reviewer')
  const selections = policy.targetByNode ?? {}
  const adaptive = policy.routingMode === 'adaptive'
  if (adaptive && (Object.keys(selections).length || (request.routing_strategy !== undefined && request.routing_strategy !== 'first'))) {
    throw new Error('Adaptive mission routing cannot be combined with pinned node targets or an ordering strategy')
  }
  if (Object.keys(selections).some(key => !byId.has(key))) throw new Error('Unknown original mission target node')
  const key = (target: typeof policy.targets[number]) => `${target.providerId}:${target.model}`
  // Every eligible target must have a usable rate for local budget accounting,
  // including targets that the planner might eventually leave unused.
  if (policy.targets.some(target => !Number.isFinite(target.inputPricePerMillionUsd) ||
      !Number.isFinite(target.outputPricePerMillionUsd) || target.inputPricePerMillionUsd <= 0 ||
      target.outputPricePerMillionUsd <= 0)) {
    throw new Error('Original mission requires known positive target prices')
  }
  const authorized = new Set(policy.targets.map(key))
  if (authorized.size !== policy.targets.length ||
      Object.values(selections).some(target => !authorized.has(target))) {
    throw new Error('Original mission target selection is not authorized')
  }
  const strategy = request.routing_strategy
  if (strategy && strategy !== 'first' && Object.keys(selections).length) {
    throw new Error('Original routing_strategy cannot be combined with pinned node targets')
  }
  const routed = new Map<string, string>()
  let routingDisclosure: MissionRoutingDisclosure | undefined
  const ancestors = (node: typeof nodes[number]) => {
    const seen = new Set<string>()
    const pending = [...(node.depends_on ?? [])]
    while (pending.length) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      pending.push(...(byId.get(id)?.depends_on ?? []))
    }
    return seen
  }
  if (strategy && strategy !== 'first') {
    // Prices are supplied by policy. No measured latency is available here.
    // The runtime retains stable order for unknown metrics.
    const pool = policy.targets.map(target => ({ ...target, name: target.providerId }))
    const helpers = {
      priceOf: (target: typeof pool[number]) =>
        Number.isFinite(target.inputPricePerMillionUsd) && Number.isFinite(target.outputPricePerMillionUsd) &&
        target.inputPricePerMillionUsd > 0 && target.outputPricePerMillionUsd > 0
          ? { input_per_million_usd: target.inputPricePerMillionUsd, output_per_million_usd: target.outputPricePerMillionUsd }
          : null,
      latencyOf: () => null,
    }
    let workerRouting: {effective_strategy: MissionRoutingDisclosure['effective']; warnings: string[];
      planned_distinct_providers: number; planned_distinct_models: number}
    const warnings: string[] = []
    const assignWorkers = (targets: typeof pool) => {
      const plan = planRouting({ targets, count: workers.length, strategy, ...helpers }) as {
        assignments: typeof pool
        routing: typeof workerRouting
      }
      if (plan.assignments.length !== workers.length) throw new Error('Original mission requires authorized routing targets')
      workerRouting = plan.routing
      workers.forEach((worker, index) => routed.set(worker.id, key(plan.assignments[index])))
    }
    const ordered = (planRouting({ targets: pool, count: pool.length, strategy, distinctOnly: true, ...helpers }) as { assignments: typeof pool }).assignments
    assignWorkers(pool)
    const availableReviewer = (reviewer: typeof reviewers[number]) =>
      ordered.find(target => ![...ancestors(reviewer)].some(dep => routed.get(dep) === key(target)))
    if (reviewers.some(reviewer => !availableReviewer(reviewer))) {
      // Reserve an authorized reviewer target and re-plan workers before dispatch.
      const reserved = ordered.find(target => key(target) === policy.reviewerTarget) ?? ordered[ordered.length - 1]
      if (!reserved) throw new Error('Original mission requires a distinct reviewer target')
      assignWorkers(pool.filter(target => key(target) !== key(reserved)))
      warnings.push('Um destino foi reservado para garantir revisão independente. O plano dos executores foi recalculado.')
    }
    for (const reviewer of reviewers) {
      const candidate = availableReviewer(reviewer)
      if (!candidate) throw new Error('Original mission requires a distinct reviewer target')
      routed.set(reviewer.id, key(candidate))
    }
    routingDisclosure = {
      requested: strategy, effective: workerRouting!.effective_strategy,
      distinctProviders: new Set(nodes.map(n => routed.get(n.id)!.split(':')[0])).size,
      distinctModels: new Set(nodes.map(n => routed.get(n.id)!.slice(routed.get(n.id)!.indexOf(':') + 1))).size,
      warnings: [...workerRouting!.warnings, ...warnings],
    }
    if (routingDisclosure.effective !== strategy) {
      routingDisclosure.warnings.push(`Estratégia efetiva dos executores: ${routingDisclosure.effective}.`)
    }
    if ((strategy === 'provider_diversity' && workerRouting!.planned_distinct_providers < 2) ||
        (strategy === 'model_diversity' && workerRouting!.planned_distinct_models < 2)) {
      routingDisclosure.warnings.push('A diversidade solicitada não foi alcançada entre os executores planejados.')
    }
  }
  const targetFor = (node: typeof nodes[number]) => Object.hasOwn(selections, node.id)
    ? selections[node.id] : routed.get(node.id) ?? (node.role === 'reviewer' ? policy.reviewerTarget : policy.executorTarget)
  if (byId.size !== nodes.length || !workers.length || !reviewers.length) {
    throw new Error('Original mission requires unique workers and independent reviewers')
  }
  const reviewed = new Set<string>()
  for (const node of nodes) {
    const dependencies = node.depends_on ?? []
    if (new Set(dependencies).size !== dependencies.length ||
        dependencies.some(dep => dep === node.id || !byId.has(dep) || byId.get(dep)?.role === 'reviewer') ||
        (node.role === 'reviewer' && dependencies.length === 0)) {
      throw new Error('Original mission requires valid worker dependencies for review')
    }
    if (node.role === 'reviewer') for (const dependency of dependencies) reviewed.add(dependency)
    if (!adaptive && node.role === 'reviewer' && dependencies.some(dep => targetFor(byId.get(dep)!) === targetFor(node))) {
      throw new Error('Original mission reviewer must use a distinct target from each reviewed worker')
    }
  }
  if (workers.some(worker => !reviewed.has(worker.id))) {
    throw new Error('Every original worker must have an independent reviewer')
  }
  // The native validator checks cycles and target authorization before consent.
  const adapted: Dz23ProviderMissionStartRequest = {
    project_id: request.project_id, mission_id: request.mission_id, goal: request.goal,
    ...(request.acceptance_criteria ? { acceptance_criteria: request.acceptance_criteria } : {}),
    plan: { nodes: nodes.map(node => ({
      ...node, executor: 'delegate',
      task_type: node.task_type,
      target: adaptive ? 'auto' : targetFor(node),
    })) },
    // Manual missions disclose and authorize only targets actually selected by
    // the plan. Adaptive routing needs the full eligible pool at execution time.
    targets: structuredClone(adaptive ? policy.targets
      : policy.targets.filter(target => nodes.some(node => targetFor(node) === key(target)))), dailyLimitUsd: policy.dailyLimitUsd,
    ...(routingDisclosure ? { routingDisclosure } : {}),
    callLimitUsd: policy.callLimitUsd, maxCalls: policy.maxCalls, routingMode: adaptive ? 'adaptive' : 'manual',
  }
  // Reuse the native target, budget, DAG and independence checks.
  validateDz23ProviderMissionStart(adapted)
  return adapted
}

/** Dispatch only through the trusted native provider mission entry point, which
 * resolves the registered project, obtains desktop consent and starts the
 * idempotent runtime session. The caller owns that entry point and policy.
 */
export async function runOriginalMissionStart<T>(input: unknown, policy: OriginalMissionProviderPolicy,
  nativeStart: (request: Dz23ProviderMissionStartRequest) => Promise<T>): Promise<T> {
  const request = adaptOriginalMissionStart(input, policy)
  return nativeStart(request)
}
