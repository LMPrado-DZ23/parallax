import { originalCliPolicySchema } from '../shared/original-mission-policy'
import { realpath } from 'node:fs/promises'
import { sanitizeExternal } from './redact'
import { originalMissionStartSchema, analyzeOriginalMissionStart } from '../mcp/mission-start-analysis'
import { runConsentedCliMissionReview, runConsentedCliMissionPatch, type CliReviewStartRequest } from './cli-review-consent'

/** Map only the single-seat shapes supported by the native CLI tools. */
export function adaptOriginalCliMission(input: unknown, rawPolicy: unknown) {
  const policy = originalCliPolicySchema.parse(rawPolicy)
  const request = originalMissionStartSchema.parse(input)
  if (request.project_id !== policy.projectId || !request.mission_id || request.resume_plan || request.lease_token !== undefined) {
    throw new Error('CLI mission requires the authorized project and mission ID without external resume or lease')
  }
  if (request.roles !== undefined || request.routing_strategy !== undefined || request.max_iterations !== undefined) {
    throw new Error('CLI mission does not expose swarm roles, routing or iteration controls')
  }
  if (!request.plan || request.plan.nodes.length !== 1 || !analyzeOriginalMissionStart(request).contract_valid) {
    throw new Error('CLI mission requires exactly one valid native CLI node')
  }
  const node = request.plan.nodes[0]
  const review = policy.kind === 'cli_review'
  const expected = review
    ? {id:'cli-review', title:'Independent CLI review', role:'reviewer', task_type:'review'}
    : {id:'cli-patch', title:'Generate isolated patch proposal', role:'worker', task_type:'code'}
  if (node.executor !== 'cli' || node.cli_id !== policy.cliId || node.id !== expected.id ||
      (node.title !== undefined && node.title !== expected.title) || (node.role ?? 'worker') !== expected.role ||
      node.task_type !== expected.task_type || node.max_attempts !== 1 || node.output_schema !== undefined ||
      (node.depends_on?.length ?? 0) !== 0) {
    throw new Error('Original CLI node differs from the authorized native CLI tool contract')
  }
  const criteria = request.acceptance_criteria ?? []
  if (criteria.length > 30 || criteria.some(value => !value.trim() || value.includes('\0')) ||
      request.goal.includes('\0') || node.prompt.includes('\0') ||
      (request.idempotency_key !== undefined && !/^[A-Za-z0-9._:-]{8,128}$/.test(request.idempotency_key))) {
    throw new Error('Original CLI request exceeds native CLI input limits')
  }
  const native: CliReviewStartRequest = {project_id:request.project_id, mission_id:request.mission_id,
    goal:request.goal, prompt:node.prompt, cli_id:policy.cliId, acceptance_criteria:criteria,
    ...(request.idempotency_key ? {idempotency_key:request.idempotency_key} : {})}
  return {kind:policy.kind, request:native}
}

type NativeOptions = Omit<Parameters<typeof runConsentedCliMissionReview>[0], 'request'>

/** Native options must come from the trusted desktop, including its grant and consent UI.
 * The native wrapper checks workspace identity, installed CLI and consent again.
 */
export async function runOriginalCliMission(input: unknown, policy: unknown, options: NativeOptions) {
  const adapted = adaptOriginalCliMission(input, policy)
  if (adapted.request.project_id !== options.workspace.projectId) throw new Error('CLI workspace is not authorized')
  return adapted.kind === 'cli_review'
    ? runConsentedCliMissionReview({...options, request:adapted.request})
    : runConsentedCliMissionPatch({...options, request:adapted.request})
}

/** Bridge the registered Parallax project identity to the separately authorized
 * desktop runtime workspace identity. Only the trusted registry may resolve it.
 */
export async function runRegisteredOriginalCliMission(input: unknown, rawPolicy: unknown, options: NativeOptions & {
  resolveProject(id: string): Promise<{project_id: string; path: string}>
  signal?: AbortSignal
}) {
  const policy = originalCliPolicySchema.parse(rawPolicy)
  const adapted = adaptOriginalCliMission(input, policy)
  options.signal?.throwIfAborted()
  const project = await options.resolveProject(policy.projectId)
  if (project.project_id !== policy.projectId) throw new Error('Registered CLI project identity changed')
  const [registeredPath, selectedPath] = await Promise.all([realpath(project.path), realpath(options.workspace.path)])
  const normalize = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
  const current = () => !options.signal?.aborted && options.isWorkspaceCurrent()
  if (normalize(registeredPath) !== normalize(selectedPath) || !current()) {
    throw new Error('Registered project does not match the current authorized CLI workspace')
  }
  const nativeOptions = {...options, isWorkspaceCurrent:current,
    request:{...adapted.request, project_id:options.workspace.projectId}}
  const result = await (adapted.kind === 'cli_patch'
    ? runConsentedCliMissionPatch(nativeOptions) : runConsentedCliMissionReview(nativeOptions))
  if (!result.ok) throw new Error(`CLI mission rejected: ${sanitizeExternal(result.error.message, 1000)}`)
  const receipt = result.value as Record<string, unknown> | null
  if (receipt?.status === 'owner_declined') return {status:'cancelled' as const}
  if (!receipt || receipt.project_id !== options.workspace.projectId || receipt.mission_id !== adapted.request.mission_id ||
      typeof receipt.job_id !== 'string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.job_id) ||
      typeof receipt.status !== 'string' || receipt.status.length > 80) {
    throw new Error('Invalid CLI mission receipt; inspect mission status before retrying')
  }
  return {status:'started' as const, project_id:policy.projectId, mission_id:adapted.request.mission_id,
    job_id:receipt.job_id, job_status:receipt.status}
}
