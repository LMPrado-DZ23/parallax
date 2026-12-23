/** Tool gateway scopes, billing classes, audit names, and enablement conditions. */
const BASE_TOOL_POLICIES = {
  list_models: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  provider_inventory: {scopes: ['admin:inventory'], costClass: 'light', billable: false},
  discover_models: {scopes: ['provider:discover'], costClass: 'discovery', billable: false},
  health_check: {scopes: ['health:execute'], costClass: 'billable', billable: true},
  verify_model: {scopes: ['health:execute'], costClass: 'billable', billable: true},
  project_init: {scopes: ['memory:write'], costClass: 'light', billable: false},
  mission_status: {scopes: ['memory:read'], costClass: 'light', billable: false},
  mission_staged_proposals: {scopes: ['memory:read'], costClass: 'light', billable: false},
  mission_staged_proposals_discard: {scopes: ['memory:write', 'mission:control'], costClass: 'light', billable: false},
  mission_cancel_local: {scopes: ['mission:control', 'memory:write'], costClass: 'light', billable: false},
  memory_checkpoint: {scopes: ['memory:write'], costClass: 'light', billable: false},
  delegate: {scopes: ['delegate:execute', 'memory:write'], costClass: 'moderate', billable: true},
  consensus: {scopes: ['delegate:execute', 'memory:write'], costClass: 'expensive', billable: true},
  swarm_run: {scopes: ['delegate:execute', 'memory:write'], costClass: 'very_expensive', billable: true},
  workspace_read: {scopes: ['workspace:read'], costClass: 'light', billable: false},
  workspace_search: {scopes: ['workspace:read'], costClass: 'light', billable: false},
  git_readonly: {scopes: ['git:read'], costClass: 'light', billable: false},
  mission_start: {scopes: ['mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  cli_mission_review_start: {scopes: ['mission:control', 'memory:write', 'cli:execute'], costClass: 'external_cli', billable: false},
  cli_mission_patch_start: {scopes: ['mission:control', 'memory:write', 'cli:execute'], costClass: 'external_cli', billable: false},
  cli_mission_patch_read: {scopes: ['memory:read'], costClass: 'light', billable: false},
  mission_status_job: {scopes: ['mission:control', 'memory:read'], costClass: 'light', billable: false},
  mission_pause: {scopes: ['mission:control', 'memory:write'], costClass: 'light', billable: false},
  mission_resume: {scopes: ['mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  mission_cancel: {scopes: ['mission:control', 'memory:write'], costClass: 'light', billable: false},
  mission_claim: {scopes: ['mission:lease', 'memory:write'], costClass: 'light', billable: false},
  mission_release: {scopes: ['mission:lease', 'memory:write'], costClass: 'light', billable: false},
  mission_task_reconciliation_preview: {scopes: ['mission:reconcile', 'memory:read'], costClass: 'light', billable: false},
  mission_task_reconciliation_open: {scopes: ['mission:reconcile', 'memory:write'], costClass: 'light', billable: false},
  mission_task_reconciliation_decide: {scopes: ['mission:reconcile', 'mission:reconcile:approve', 'memory:write'], costClass: 'light', billable: false},
  mission_task_reconciliation_redrive: {scopes: ['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  mission_task_dlq_redrive_preview: {scopes: ['mission:reconcile', 'memory:read'], costClass: 'light', billable: false},
  mission_task_dlq_redrive: {scopes: ['mission:reconcile', 'mission:reconcile:redrive', 'mission:control', 'memory:write', 'delegate:execute'], costClass: 'very_expensive', billable: true},
  memory_erase_preview: {scopes: ['memory:read', 'memory:erase'], costClass: 'light', billable: false},
  memory_erase_confirm: {scopes: ['memory:erase'], costClass: 'light', billable: false},
  handoff_export: {scopes: ['memory:read'], costClass: 'light', billable: false},
  mission_list: {scopes: ['memory:read'], costClass: 'light', billable: false},
  budget_reservations_list: {scopes: ['memory:read'], costClass: 'light', billable: false},
  budget_system_reservations_list: {scopes: ['admin:inventory'], costClass: 'light', billable: false},
  budget_system_reconcile: {scopes: ['budget:reconcile'], costClass: 'light', billable: false},
  budget_system_reconcile_decide: {scopes: ['budget:reconcile', 'budget:reconcile:approve'], costClass: 'light', billable: false},
  playbook_get: {scopes: ['memory:read'], costClass: 'light', billable: false},
  routing_explain: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  cost_estimate: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  patch_validate_approve: {scopes: ['sandbox:approve'], costClass: 'light', billable: false},
  patch_validate: {scopes: ['sandbox:execute'], costClass: 'expensive', billable: false},
  account_status: {scopes: ['provider:discover'], costClass: 'light', billable: false},
  cli_inventory: {scopes: ['provider:discover'], costClass: 'light', billable: false}
};
const WORKSPACE_TOOLS = new Set(['workspace_read', 'workspace_search', 'git_readonly']);

export const TOOL_POLICIES = Object.freeze(Object.fromEntries(Object.entries(BASE_TOOL_POLICIES).map(([name, policy]) => [name, Object.freeze({
  ...policy, audit_event: `tool.${name}`, enabled_by: name === 'patch_validate' ? 'DZ23_SANDBOX_ENABLED' : WORKSPACE_TOOLS.has(name) ? 'DZ23_WORKSPACE_ROOTS' : 'core'
})])));

/** Whether the gateway exposes a tool under this configuration. */
export function toolEnabled(name, cfg = {}) {
  const policy = TOOL_POLICIES[name];
  if (!policy) return false;
  if (policy.enabled_by === 'DZ23_SANDBOX_ENABLED' || name === 'patch_validate_approve') return Boolean(cfg.sandboxEnabled && cfg.workspaceRoots?.length && cfg.sandboxCommands?.length);
  return policy.enabled_by === 'DZ23_WORKSPACE_ROOTS' ? Boolean(cfg.workspaceRoots?.length) : true;
}
