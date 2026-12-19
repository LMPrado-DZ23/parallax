import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {isProtectedName} from './workspace.js';
import {maskSecrets} from './privacy.js';

export const MAX_ACP_STAGED_FILES = 128;
export const MAX_ACP_STAGED_BYTES = 1024 * 1024;
export const MAX_ACP_STAGED_BASE_BYTES = 1024 * 1024;
const TERMINAL_MISSION_STATES = new Set(['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'resumed', 'superseded']);
const TERMINAL_TASK_STATES = new Set(['succeeded', 'failed', 'blocked', 'skipped', 'cancelled', 'superseded']);

export function validateAcpStagedChanges(value) {
  if (!Array.isArray(value) || value.length > MAX_ACP_STAGED_FILES) throw new ToolError('provider_effect_unknown', 'ACP staged proposal is missing or exceeds its file limit');
  let totalBytes = 0;
  let totalBaseBytes = 0;
  const paths = new Set();
  return value.map(change => {
    if (!change || typeof change !== 'object' || Array.isArray(change)
        || Object.keys(change).some(key => !['path', 'baseSha256', 'stagedSha256', 'baseContent', 'content'].includes(key))
        || typeof change.path !== 'string' || change.path.startsWith('/') || change.path.includes('\\')
        || change.path.split('/').some(segment => !segment || segment === '.' || segment === '..' || isProtectedName(segment))
        || typeof change.content !== 'string' || maskSecrets(change.content) !== change.content
        || !/^[a-f0-9]{64}$/.test(change.baseSha256) || !/^[a-f0-9]{64}$/.test(change.stagedSha256)) {
      throw new ToolError('provider_effect_unknown', 'ACP staged proposal has an invalid path, secret, content, or hash');
    }
    if (paths.has(change.path)) throw new ToolError('provider_effect_unknown', 'ACP staged proposal contains duplicate paths');
    paths.add(change.path);
    const bytes = Buffer.from(change.content, 'utf8');
    totalBytes += bytes.byteLength;
    if (bytes.byteLength > 256 * 1024 || totalBytes > MAX_ACP_STAGED_BYTES
        || createSha256(bytes) !== change.stagedSha256) {
      throw new ToolError('provider_effect_unknown', 'ACP staged proposal exceeds limits or has a content hash mismatch');
    }
    const result = {path: change.path, baseSha256: change.baseSha256, stagedSha256: change.stagedSha256, content: change.content};
    if (change.baseContent !== undefined) {
      if (typeof change.baseContent !== 'string' || maskSecrets(change.baseContent) !== change.baseContent) {
        throw new ToolError('provider_effect_unknown', 'ACP staged proposal baseline is invalid or contains a detected secret');
      }
      const baseBytes = Buffer.from(change.baseContent, 'utf8');
      totalBaseBytes += baseBytes.byteLength;
      if (baseBytes.byteLength > 256 * 1024 || totalBaseBytes > MAX_ACP_STAGED_BASE_BYTES
          || createSha256(baseBytes) !== change.baseSha256) {
        throw new ToolError('provider_effect_unknown', 'ACP staged proposal baseline exceeds limits or has a content hash mismatch');
      }
      result.baseContent = change.baseContent;
    }
    return result;
  });
}

function createSha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export async function readMissionStagedProposals(memory, projectId, missionId) {
  const state = await memory.getMission(projectId, missionId);
  if (!state) throw new ToolError('mission_not_found', 'Mission was not found in this project');
  const tasks = state.task_state?.tasks;
  if (!tasks || typeof tasks !== 'object' || Array.isArray(tasks)) {
    return {project_id: projectId, mission_id: missionId, plan_hash: state.task_state?.plan_hash ?? null, proposals: []};
  }
  let totalBytes = 0;
  const proposals = Object.entries(tasks).flatMap(([task_id, task]) => {
    if (!task || typeof task !== 'object' || task.staged_changes === undefined) return [];
    const changes = validateAcpStagedChanges(task.staged_changes);
    totalBytes += changes.reduce((sum, change) => sum + Buffer.byteLength(change.content, 'utf8'), 0);
    if (totalBytes > MAX_ACP_STAGED_BYTES) throw new ToolError('mission_proposal_corrupt', 'Mission staged proposals exceed the aggregate limit');
    return changes.length ? [{task_id, title: String(task.title || task_id).slice(0, 200), changes}] : [];
  });
  return {project_id: projectId, mission_id: missionId,
    plan_hash: typeof state.task_state?.plan_hash === 'string' ? state.task_state.plan_hash : null,
    proposal_digest: createSha256(Buffer.from(JSON.stringify(proposals), 'utf8')), proposals};
}

export async function discardMissionStagedProposals(memory, {projectId, missionId, expectedDigest, actor}) {
  if (typeof expectedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedDigest)) {
    throw new ToolError('invalid_proposal_digest', 'A valid proposal digest is required to discard staged proposals');
  }
  if (typeof actor !== 'string' || !actor.trim() || actor.length > 512) {
    throw new ToolError('invalid_proposal_actor', 'An authenticated actor is required to discard staged proposals');
  }
  const actorDigest = createSha256(Buffer.from(actor, 'utf8'));
  let outcome;
  await memory.mutateMission(projectId, missionId, current => {
    const tasks = current.task_state?.tasks;
    if (!TERMINAL_MISSION_STATES.has(current.loop_state?.status)
        || !tasks || typeof tasks !== 'object' || Array.isArray(tasks)
        || Object.values(tasks).some(task => !task || !TERMINAL_TASK_STATES.has(task.state))) {
      throw new ToolError('mission_not_terminal', 'Staged proposals can be discarded only after every mission task is terminal');
    }
    const proposals = Object.entries(tasks && typeof tasks === 'object' && !Array.isArray(tasks) ? tasks : {})
      .flatMap(([task_id, task]) => task?.staged_changes === undefined ? [] : [{task_id,
        title: String(task.title || task_id).slice(0, 200), changes: validateAcpStagedChanges(task.staged_changes)}])
      .filter(proposal => proposal.changes.length > 0);
    const actualDigest = createSha256(Buffer.from(JSON.stringify(proposals), 'utf8'));
    if (actualDigest !== expectedDigest) {
      if (proposals.length === 0 && current.staged_proposal_discard?.proposal_digest === expectedDigest) {
        outcome = {discarded: true, replayed: true, proposal_digest: expectedDigest,
          files: current.staged_proposal_discard.files};
        return current;
      }
      throw new ToolError('mission_proposal_changed', 'Staged proposals changed; read them again before discarding');
    }
    if (proposals.length === 0) throw new ToolError('mission_proposals_empty', 'There are no staged proposals to discard');
    const files = proposals.flatMap(proposal => proposal.changes.map(change => change.path));
    const at = new Date().toISOString();
    const nextTasks = Object.fromEntries(Object.entries(tasks ?? {}).map(([taskId, task]) => {
      if (task?.staged_changes === undefined) return [taskId, task];
      const {staged_changes: _discarded, ...safeTask} = task;
      return [taskId, {...safeTask, staged_proposal_status: 'discarded'}];
    }));
    outcome = {discarded: true, replayed: false, proposal_digest: expectedDigest, files};
    return {...current, task_state: {...current.task_state, tasks: nextTasks},
      staged_proposal_discard: {proposal_digest: expectedDigest, file_count: files.length, files,
        actor_sha256: actorDigest, discarded_at: at}, sequence: (current.sequence || 0) + 1, updated_at: at};
  });
  return outcome;
}
