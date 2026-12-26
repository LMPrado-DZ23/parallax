import { z } from 'zod'
import { assertMissionOutputSchema } from '../main/dz23-mission-output-schema'

const role = z.enum(['worker','architect','backend','frontend','security','qa','devops','reviewer'])
const id = z.string().min(1).max(120).regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/)
const nonblank = (max: number) => z.string().min(1).max(max).regex(/\S/)

// The original runtime contract is accepted for inspection only. No credentials,
// filesystem access, routing, or execution are involved in this analysis.
export const originalMissionStartSchema = z.object({
  project_id:id.optional(), mission_id:id.optional(), goal:nonblank(8000),
  idempotency_key:z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional(),
  acceptance_criteria:z.array(z.string().min(1).max(2000)).max(200).optional(),
  roles:z.array(role.exclude(['worker'])).max(7).optional(),
  routing_strategy:z.enum(['first','round_robin','provider_diversity','model_diversity','cost_optimized','latency_optimized']).optional(),
  max_iterations:z.number().int().min(1).max(20).optional(),
  plan:z.object({nodes:z.array(z.object({
    id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/), title:z.string().max(200).optional(),
    role:role.optional(), prompt:nonblank(32000), executor:z.enum(['acp','cli']).optional(),
    cli_id:z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/).optional(),
    depends_on:z.array(z.string().max(64)).max(30).refine(v=>new Set(v).size===v.length).optional(),
    task_type:z.enum(['general','code','review','design','security','testing','ops','summary']).optional(),
    output_schema:z.record(z.string(),z.unknown()).optional(), max_attempts:z.number().int().min(1).max(3).optional(),
  }).strict()).min(1).max(30)}).strict().optional(),
  resume_plan:z.boolean().optional(), lease_token:z.string().max(128).optional(),
}).strict()

export function analyzeOriginalMissionStart(input: z.infer<typeof originalMissionStartSchema>) {
  const issues: string[] = []
  const nodes = input.plan?.nodes ?? []
  const byId = new Map(nodes.map(n=>[n.id,n]))
  if (byId.size!==nodes.length) issues.push('duplicate_node_id')
  if (input.idempotency_key && !input.mission_id) issues.push('idempotency_requires_mission_id')
  for (const node of nodes) {
    if (node.output_schema !== undefined) {
      try { assertMissionOutputSchema(node.output_schema) }
      catch { issues.push(`invalid_output_schema:${node.id}`) }
    }
    if (node.executor==='cli' && (!node.cli_id || !['worker','reviewer'].includes(node.role ?? 'worker'))) issues.push(`invalid_cli_selection:${node.id}`)
    if (node.executor!=='cli' && node.cli_id!==undefined) issues.push(`unexpected_cli_id:${node.id}`)
    if (node.depends_on?.some(dep=>dep===node.id || !byId.has(dep))) issues.push(`invalid_dependency:${node.id}`)
  }
  const visited = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string): boolean {
    if (visiting.has(id)) return false
    if (visited.has(id)) return true
    visiting.add(id)
    for (const dep of byId.get(id)?.depends_on ?? []) if (byId.has(dep) && !visit(dep)) return false
    visiting.delete(id)
    visited.add(id)
    return true
  }
  if (nodes.some(n=>!visit(n.id))) issues.push('dependency_cycle')
  // This inspection has no project registry, destination policy or consent.
  // Report the limits of the actual original-contract dispatch route separately.
  const blockers = ['registered_project_and_explicit_provider_policy_required', 'native_owner_consent_required']
  if (!nodes.length) {
    blockers.push('swarm_loop_not_equivalent_to_acp_or_provider_mission')
    blockers.push('bounded_worker_review_requires_explicit_plan_when_missing_policy')
  }
  if (nodes.some(n=>n.executor==='cli')) blockers.push('cli_id_requires_verified_local_profile_and_native_consent')
  if (nodes.some(n=>n.executor==='acp')) blockers.push('acp_requires_registered_profile_selection')
  if (nodes.some(n=>!n.executor)) blockers.push('delegate_requires_explicit_provider_targets_and_budget')
  if (input.lease_token!==undefined) blockers.push('original_external_lease_semantics_not_mapped')
  if (input.resume_plan) blockers.push('resume_requires_persisted_matching_intent_and_native_consent')
  if (input.idempotency_key) blockers.push('original_idempotency_requires_identical_request_and_policy')
  if (input.roles?.length || input.routing_strategy !== undefined || input.max_iterations !== undefined) {
    blockers.push('dag_options_require_exact_pinned_target_compatibility')
  }
  const workers = nodes.filter(n => (n.role ?? 'worker') !== 'reviewer')
  const reviewers = nodes.filter(n => n.role === 'reviewer')
  if (nodes.length && (!workers.length || !reviewers.length || workers.some(w => !reviewers.some(r => r.depends_on?.includes(w.id))))) {
    blockers.push('original_dispatch_requires_independent_review_of_each_worker')
  }
  return { contract_valid:issues.length===0, issues, executable:false, blockers,
    node_count:nodes.length, execution_performed:false,
    guidance:'For supported provider DAGs use mission_start_original with a registered project and explicit policy. Without a plan, only the explicit single_worker_review policy can create a bounded provider mission. For ACP/CLI use the dedicated consented routes. This analysis never dispatches.' }
}
