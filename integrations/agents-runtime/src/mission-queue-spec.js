import {ToolError} from './errors.js';
import {validatePlan, fullPlanHash} from './mission-dag.js';
import {ROUTING_STRATEGIES, SWARM_ROLES} from './constants.js';
import {validateMissionTaskRedriveSpec} from './mission-task-reconciliation.js';

export const MISSION_QUEUE_SPEC_LIMIT_BYTES = 512 * 1024;

export function missionQueueSpec(job) {
  if (job.externalFence) return null;
  const spec = {schema: 1, goal: job.goal, ...(job.nodes ? {nodes: job.nodes, plan_hash: job.plan_hash, resume_plan: job.resume_plan === true} : {}),
    ...(job.providerCallLimit !== undefined ? {provider_call_limit:job.providerCallLimit} : {}),
    ...(job.redrive ? {redrive: job.redrive} : {}),
    roles: job.roles, routing_strategy: job.routing_strategy, acceptance_criteria: job.acceptance_criteria,
    max_iterations: job.max_iterations, ...(job.deadline_at ? {deadline_at: job.deadline_at} : {})};
  const bytes = Buffer.byteLength(JSON.stringify(spec));
  if (bytes > MISSION_QUEUE_SPEC_LIMIT_BYTES) {
    throw new ToolError('mission_queue_payload_too_large', 'Mission job cannot be admitted because its recovery payload exceeds the persistent queue limit',
      {bytes, max_bytes: MISSION_QUEUE_SPEC_LIMIT_BYTES});
  }
  return spec;
}

export function validateMissionQueueSpec(spec) {
  if (spec?.provider_call_limit !== undefined && (!Number.isSafeInteger(spec.provider_call_limit) ||
      spec.provider_call_limit < 1 || spec.provider_call_limit > 100)) {
    throw new ToolError('mission_queue_spec_invalid', 'Invalid persisted provider call limit');
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec) || spec.schema !== 1 ||
      typeof spec.goal !== 'string' || !spec.goal.trim() || !Array.isArray(spec.roles) ||
      !spec.roles.length || spec.roles.length > 7 || spec.roles.some(role => !SWARM_ROLES.includes(role)) ||
      !ROUTING_STRATEGIES.includes(spec.routing_strategy) || !Number.isInteger(spec.max_iterations) ||
      spec.max_iterations < 1 || spec.max_iterations > (spec.nodes === undefined ? 20 : 30) ||
      (spec.acceptance_criteria !== undefined && (!Array.isArray(spec.acceptance_criteria) || spec.acceptance_criteria.some(item => typeof item !== 'string')))) {
    throw new ToolError('mission_queue_spec_invalid', 'Persisted mission queue recovery specification is invalid or unsupported');
  }
  if (Buffer.byteLength(JSON.stringify(spec)) > MISSION_QUEUE_SPEC_LIMIT_BYTES) {
    throw new ToolError('mission_queue_payload_too_large', 'Persisted mission queue recovery specification exceeds its size limit');
  }
  if (spec.deadline_at !== undefined && (typeof spec.deadline_at !== 'string' ||
      !Number.isFinite(Date.parse(spec.deadline_at)) || new Date(spec.deadline_at).toISOString() !== spec.deadline_at)) {
    throw new ToolError('mission_queue_spec_invalid', 'Persisted mission deadline is invalid or unsupported');
  }
  if (spec.nodes === undefined) return null;
  if (typeof spec.plan_hash !== 'string' || typeof spec.resume_plan !== 'boolean') {
    throw new ToolError('mission_queue_spec_invalid', 'Persisted plan recovery metadata is invalid or unsupported');
  }
  const nodes = validatePlan({nodes: spec.nodes});
  if (spec.redrive !== undefined) {
    validateMissionTaskRedriveSpec(spec.redrive);
    if (fullPlanHash(nodes) !== spec.redrive.plan_hash) {
      throw new ToolError('mission_queue_spec_invalid', 'Persisted redrive plan digest does not match its normalized nodes');
    }
  }
  return nodes;
}
