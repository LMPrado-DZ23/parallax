import path from 'node:path';
import {validateAcpStagedChanges} from './acp-staged-proposal.js';
import {assertOutputSchemaDefinition} from './tool-extensions.js';

export const ACP_TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const ACP_MAX_DURATION_MS = 30 * 60_000;
const ID = ACP_TASK_ID;
const MAX_DURATION_MS = ACP_MAX_DURATION_MS;
const TASK_KEYS = new Set(['missionId', 'taskId', 'jobId', 'attemptId', 'runtimeId', 'policy', 'workspace', 'prompt', 'deadline', 'budgetMs', 'capabilities', 'reviewChanges', 'outputSchema']);

export function fail(code, message, details = {}) {
  return Object.assign(new Error(message), {code, retryAllowed: false, ...details});
}
export function validateAcpTaskInput(input, clampBudgetToDeadline = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('task input must be an object');
  if (Object.keys(input).some(key => !TASK_KEYS.has(key))) throw fail('acp_task_input_invalid', 'Task input contains fields outside the authorized task contract');
  if (input.outputSchema !== undefined) assertOutputSchemaDefinition(input.outputSchema);
  for (const key of ['missionId', 'taskId', 'jobId', 'attemptId']) {
    if (typeof input[key] !== 'string' || !ID.test(input[key])) throw new TypeError(`${key} must be a valid identifier`);
  }
  if (typeof input.runtimeId !== 'string' || !ID.test(input.runtimeId)) throw new TypeError('runtimeId must be a valid configured runtime identifier');
  if (!['READ_ONLY_REVIEW', 'STAGED_EXECUTION'].includes(input.policy)) throw fail('acp_policy_denied', 'Unsupported ACP task policy');
  if (typeof input.workspace !== 'string' || !path.isAbsolute(input.workspace)) throw new TypeError('workspace must be an absolute authorized workspace path');
  if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 32_000) throw new TypeError('prompt must be non-empty and at most 32000 characters');
  if (!Number.isSafeInteger(input.deadline) || input.deadline <= Date.now()) throw new TypeError('deadline must be a future Unix timestamp in milliseconds');
  if (!Number.isSafeInteger(input.budgetMs) || input.budgetMs < 1 || input.budgetMs > MAX_DURATION_MS) throw new RangeError(`budgetMs must be from 1 through ${MAX_DURATION_MS}`);
  const remaining = input.deadline - Date.now();
  if (!clampBudgetToDeadline && input.budgetMs > remaining) throw new RangeError('budgetMs must not exceed the remaining task deadline');
  const required = input.policy === 'READ_ONLY_REVIEW'
    ? [{name: 'fs.readTextFile', mode: 'read'}]
    : [{name: 'fs.readTextFile', mode: 'read'}, {name: 'fs.writeTextFile', mode: 'write'}];
  if (!Array.isArray(input.capabilities) || input.capabilities.length !== required.length
      || input.capabilities.some((capability, index) => !capability || typeof capability !== 'object' || Array.isArray(capability)
        || Object.keys(capability).some(key => !['name', 'mode'].includes(key))
        || capability.name !== required[index].name || capability.mode !== required[index].mode)) {
    throw fail('acp_capability_denied', `${input.policy} received an unexpected capability set`);
  }
  if (input.reviewChanges !== undefined && input.policy !== 'READ_ONLY_REVIEW') {
    throw fail('acp_capability_denied', 'Staged review artifacts can be provided only to a read-only reviewer');
  }
  const reviewChanges = input.reviewChanges === undefined ? [] : validateAcpStagedChanges(input.reviewChanges);
  if (reviewChanges.some(change => change.baseContent === undefined)) {
    throw fail('acp_review_artifacts_invalid', 'A staged review artifact is missing its verified baseline content');
  }
  return reviewChanges;
}
