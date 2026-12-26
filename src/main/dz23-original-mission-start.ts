import { z } from 'zod'
import { validateDz23ProviderMissionStart, type Dz23ProviderMissionStartRequest } from './dz23-mission-consent'
// @ts-expect-error The embedded runtime exports its JavaScript routing implementation.
import { orderTargets } from '../../integrations/agents-runtime/src/routing.js'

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
const original = z.object({
  idempotency_key: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional(),
  project_id: id,
  mission_id: id,
  goal: z.string().min(1).max(8000).regex(/\S/),
  acceptance_criteria: z.array(z.string().min(1).max(2000).regex(/\S/)).max(32).optional(),
  roles: z.array(role.exclude(['worker'])).max(7).optional(),
  routing_strategy: z.enum(['first', 'round_robin', 'provider_diversity', 'model_diversity', 'cost_optimized', 'latency_optimized']).optional(),
  max_iterations: z.number().int().min(1).max(20).optional(),
  plan: z.object({ nodes: z.array(node).min(2).max(30) }).strict().optional(),
  resume_plan: z.boolean().optional(),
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
    const declared = new Set(request.plan.nodes.map(node => node.role).filter(value => value !== 'worker'))
    if (request.roles !== undefined && (!request.roles.length || new Set(request.roles).size !== request.roles.length ||
        request.roles.length !== declared.size || request.roles.some(value => !declared.has(value)))) {
      throw new Error('Original roles must match the distinct non-worker DAG roles')
    }
    if (request.routing_strategy && request.routing_strategy !== 'first' && Object.keys(policy.targetByNode ?? {}).length) {
      throw new Error('Original routing_strategy cannot be combined with pinned node targets')
    }
    if (request.max_iterations !== undefined && request.max_iterations !== request.plan.nodes.length) {
      throw new Error('Original max_iterations must equal the DAG node count')
    }
  }
  const nodes: z.infer<typeof node>[] = request.plan?.nodes ?? [
    { id: 'work', role: 'worker' as const, prompt: `Execute the mission goal:\n${request.goal}` },
    { id: 'review', role: 'reviewer' as const, prompt: `Independently review the worker's result against the mission goal and acceptance criteria.\n${request.goal}`, depends_on: ['work'] },
  ]
  const byId = new Map(nodes.map(node => [node.id, node]))
  const workers = nodes.filter(node => node.role !== 'reviewer')
  const reviewers = nodes.filter(node => node.role === 'reviewer')
  const selections = policy.targetByNode ?? {}
  const adaptive = policy.routingMode === 'adaptive'
  if (adaptive && (Object.keys(selections).length || (request.routing_strategy && request.routing_strategy !== 'first'))) {
    throw new Error('Adaptive mission routing cannot be combined with pinned node targets or an ordering strategy')
  }
  if (Object.keys(selections).some(key => !byId.has(key))) throw new Error('Unknown original mission target node')
  const routed = new Map<string, string>()
  if (request.routing_strategy && request.routing_strategy !== 'first') {
    const pool = policy.targets.map(t => ({...t, name: t.providerId}))
    const ordered: typeof pool = orderTargets(pool, request.routing_strategy, {
      priceOf: (t: typeof pool[number]) => ({input_per_million_usd: t.inputPricePerMillionUsd, output_per_million_usd: t.outputPricePerMillionUsd}),
      // No measured latency is supplied by this policy. The runtime preserves rotation order.
      latencyOf: () => null,
    })
    const spread = ['round_robin', 'provider_diversity', 'model_diversity'].includes(request.routing_strategy)
    const key = (t: typeof pool[number]) => `${t.providerId}:${t.model}`
    if (!ordered.length) throw new Error('Original mission requires authorized routing targets')
    workers.forEach((worker, index) => routed.set(worker.id, key(ordered[spread ? index % ordered.length : 0])))
    // A reviewer must be distinct from all of its dependencies. Reserve one
    // target for review when a spread would otherwise consume the whole pool.
    if (reviewers.some(reviewer => !ordered.some(t => !(reviewer.depends_on ?? []).some(id => routed.get(id) === key(t))))) {
      if (ordered.length < 2) throw new Error('Original mission requires a distinct reviewer target')
      workers.forEach((worker, index) => routed.set(worker.id, key(ordered[index % (ordered.length - 1)])))
    }
    for (const reviewer of reviewers) {
      const used = new Set((reviewer.depends_on ?? []).map(id => routed.get(id)))
      const candidate = ordered.find(t => !used.has(key(t)))
      if (!candidate) throw new Error('Original mission requires a distinct reviewer target')
      routed.set(reviewer.id, key(candidate))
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
    targets: structuredClone(!adaptive && request.routing_strategy && request.routing_strategy !== 'first'
      ? policy.targets.filter(t => nodes.some(n => targetFor(n) === `${t.providerId}:${t.model}`)) : policy.targets), dailyLimitUsd: policy.dailyLimitUsd,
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
