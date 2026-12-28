import { originalMissionStartSchema, analyzeOriginalMissionStart } from '../mcp/mission-start-analysis'
import { validateDz23AcpMissionStartRequest, type Dz23AcpMissionStartRequest } from './dz23-acp-mission-request'

/** Trusted application policy. Profile IDs are resolved and consented by the native ACP route. */
export type OriginalAcpPolicy = {
  projectId: string
  executorProfileId?: string
  reviewerProfileId?: string
  candidateProfileIds?: string[]
}

/** Prepare only the exact native two-seat ACP plan. Never translate arbitrary CLI commands,
 * prompts, schemas or retry semantics into the native staged-execution contract.
 */
export function adaptOriginalAcpMission(input: unknown, policy: OriginalAcpPolicy) {
  const request = originalMissionStartSchema.parse(input)
  if (!request.project_id || request.project_id !== policy.projectId || !request.mission_id) {
    throw new Error('Original ACP requires an authorized project and mission ID')
  }
  if (request.resume_plan || request.lease_token !== undefined) {
    throw new Error('Original ACP resume and external leases require a separate durable recovery contract')
  }
  if (!request.plan || !analyzeOriginalMissionStart(request).contract_valid) {
    throw new Error('Original ACP requires a valid explicit DAG')
  }
  if (request.routing_strategy !== undefined && request.routing_strategy !== 'first') {
    throw new Error('Original ACP routing_strategy is incompatible with pinned profiles')
  }
  if (request.max_iterations !== undefined && request.max_iterations !== 1) {
    throw new Error('Original ACP max_iterations must match the native single iteration')
  }
  if (request.roles !== undefined && (request.roles.length !== 1 || request.roles[0] !== 'reviewer')) {
    throw new Error('Original ACP roles must match the native worker and reviewer')
  }
  const nodes = request.plan.nodes
  const worker = nodes.find(node => node.id === 'execute')
  const taskType = worker?.task_type ?? 'code'
  if (taskType === 'review') throw new Error('Original ACP executor cannot use review task_type')
  const native: Dz23AcpMissionStartRequest = {
    project_id: request.project_id, goal: request.goal, task_type: taskType,
    acceptance_criteria: request.acceptance_criteria,
    ...(policy.candidateProfileIds
      ? {routing_mode:'adaptive' as const,candidate_profile_ids:policy.candidateProfileIds}
      : {routing_mode:'manual' as const,executor_profile_id:policy.executorProfileId,reviewer_profile_id:policy.reviewerProfileId}),
  }
  const validated = validateDz23AcpMissionStartRequest(native, request.mission_id)
  if (nodes.length !== 2) throw new Error('Original ACP requires the native two-node plan')
  for (const expected of validated.mission.plan.nodes) {
    const node = nodes.find(candidate => candidate.id === expected.id)
    if (!node || node.executor !== 'acp' || node.cli_id !== undefined || node.output_schema !== undefined ||
        (node.role ?? 'worker') !== expected.role || (node.task_type ?? (node.role === 'reviewer' ? 'review' : 'code')) !== expected.task_type ||
        node.prompt !== expected.prompt || (node.title !== undefined && node.title !== expected.title) ||
        (node.max_attempts ?? 1) !== 1 || JSON.stringify(node.depends_on ?? []) !== JSON.stringify(expected.depends_on)) {
      throw new Error('Original ACP node differs from the native staged execution and read-only review contract')
    }
  }
  return { missionId: request.mission_id, request: native, originalKey:request.idempotency_key }
}

/** The supplied dispatcher must be the trusted native ACP consent and execution route. */
export async function runOriginalAcpMission<T>(input: unknown, policy: OriginalAcpPolicy,
  nativeStart: (request: Dz23AcpMissionStartRequest, missionId: string, originalKey?:string) => Promise<T>): Promise<T> {
  const adapted = adaptOriginalAcpMission(input, policy)
  return adapted.originalKey ? nativeStart(adapted.request,adapted.missionId,adapted.originalKey) : nativeStart(adapted.request,adapted.missionId)
}
