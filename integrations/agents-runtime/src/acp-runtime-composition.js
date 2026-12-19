import path from 'node:path';
import {createDockerAcpDagExecutor} from './docker-acp-process.js';
import {createAcpProfileRegistry} from './acp-profile-registry.js';

const PROJECT_ID = /^parallax-[a-f0-9]{32}$/;
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const PROFILE_ID = /^[a-z0-9](?:[a-z0-9._-]{0,62})$/;

/**
 * Compose a mission executor from a main-process-bound project, immutable profile
 * catalog, and per-task opaque profile IDs. No command, argv, env or path is read
 * from a mission task. Provider API/OAuth credentials are deliberately absent.
 */
export function createTrustedDockerAcpMissionExecutor({cfg, projectId, profiles, taskProfiles, verifyProfile,
  createReader, createStagedFilesystem, createEgressNetwork, startAcpProcess, resolveContext, remove,
  hostPlatform, timeoutMs, budgetMs, deadlineMs, now} = {}) {
  if (!cfg || !PROJECT_ID.test(projectId ?? '') || !Array.isArray(cfg.workspaceRoots)
      || cfg.workspaceRoots.length !== 1 || typeof cfg.workspaceRoots[0] !== 'string'
      || !path.isAbsolute(cfg.workspaceRoots[0]) || path.resolve(cfg.workspaceRoots[0]) !== cfg.workspaceRoots[0]) {
    throw new TypeError('ACP mission composition requires one canonical workspace bound to a registered project');
  }
  if (!taskProfiles || typeof taskProfiles !== 'object' || Array.isArray(taskProfiles)
      || (Object.getPrototypeOf(taskProfiles) !== Object.prototype && Object.getPrototypeOf(taskProfiles) !== null)
      || Object.keys(taskProfiles).length < 2 || Object.keys(taskProfiles).length > 30) {
    throw new TypeError('ACP mission composition requires a bounded per-task profile map');
  }
  const selected = Object.create(null);
  for (const [taskId, profileId] of Object.entries(taskProfiles)) {
    if (!TASK_ID.test(taskId) || typeof profileId !== 'string' || !PROFILE_ID.test(profileId)) {
      throw new TypeError('ACP task profile map contains an invalid task or opaque profile ID');
    }
    selected[taskId] = profileId;
  }
  const selectedIds = new Set(Object.values(selected));
  if (selectedIds.size < 2) throw new TypeError('Independent ACP execution requires at least two distinct runtime profiles');

  const registry = createAcpProfileRegistry({profiles, verifyProfile});
  const defaultRuntimeId = Object.values(selected)[0];
  const resolveRuntimeId = ({job, task} = {}) => {
    if (!job || job.project_id !== projectId || !task || typeof task.id !== 'string') {
      throw Object.assign(new Error('ACP task is outside its bound project or task plan'), {code: 'acp_project_scope_denied'});
    }
    if (!Array.isArray(job.nodes) || job.nodes.length < 2 || job.nodes.length > 30) {
      throw Object.assign(new Error('ACP execution requires a complete bounded mission DAG'), {code: 'acp_plan_invalid'});
    }
    const acpNodes = job.nodes.filter(node => node?.executor === 'acp');
    if (acpNodes.length !== job.nodes.length || acpNodes.some(node => !node || !TASK_ID.test(node.id ?? '') || !selected[node.id])
        || Object.keys(selected).length !== acpNodes.length
        || acpNodes.some(node => !Object.hasOwn(selected, node.id))) {
      throw Object.assign(new Error('Every mission task must use its main-process-approved ACP profile mapping'), {code: 'acp_plan_invalid'});
    }
    const reviewers = acpNodes.filter(node => node.role === 'reviewer');
    const executors = acpNodes.filter(node => node.role !== 'reviewer');
    if (!reviewers.length || !executors.length
        || reviewers.some(reviewer => executors.some(executor => selected[reviewer.id] === selected[executor.id]))) {
      throw Object.assign(new Error('ACP mission requires an independent reviewer using a different runtime profile'), {code: 'acp_reviewer_independence_required'});
    }
    const id = selected[task.id];
    if (!id) throw Object.assign(new Error('ACP task has no main-process-approved runtime profile'), {code: 'acp_runtime_unavailable'});
    return id;
  };
  const resolveWorkspace = ({job} = {}) => {
    if (!job || job.project_id !== projectId) {
      throw Object.assign(new Error('ACP task is outside its bound project workspace'), {code: 'acp_workspace_denied'});
    }
    return cfg.workspaceRoots[0];
  };
  const resolveRuntime = id => registry.resolve(id);
  const verifyRuntime = async profile => {
    const verified = await registry.resolve(profile?.id);
    if (verified !== profile) throw Object.assign(new Error('ACP runtime profile changed after resolution'), {code: 'acp_runtime_unverified'});
    return verified;
  };

  return createDockerAcpDagExecutor({cfg, runtimeId: defaultRuntimeId, resolveRuntimeId, resolveWorkspace,
    resolveRuntime, verifyRuntime, ...(createReader ? {createReader} : {}),
    ...(createStagedFilesystem ? {createStagedFilesystem} : {}), ...(createEgressNetwork ? {createEgressNetwork} : {}),
    ...(startAcpProcess ? {startAcpProcess} : {}), ...(resolveContext ? {resolveContext} : {}), ...(remove ? {remove} : {}),
    ...(hostPlatform ? {hostPlatform} : {}), ...(timeoutMs ? {timeoutMs} : {}), ...(budgetMs ? {budgetMs} : {}),
    ...(deadlineMs ? {deadlineMs} : {}), ...(now ? {now} : {})});
}

/** Parse the three main-process-only values passed to the isolated runtime child. */
export function createAcpMissionExecutorFromEnvironment(env, cfg, options = {}) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) throw new TypeError('ACP runtime environment is required');
  const keys = ['DZ23_ACP_PROJECT_ID', 'DZ23_ACP_PROFILE_CATALOG_JSON', 'DZ23_ACP_TASK_PROFILES_JSON'];
  const present = keys.filter(key => env[key] !== undefined);
  if (!present.length) return undefined;
  if (present.length !== keys.length || keys.some(key => typeof env[key] !== 'string' || !env[key].length)) {
    throw new TypeError('ACP runtime environment is incomplete');
  }
  if (Buffer.byteLength(env.DZ23_ACP_PROFILE_CATALOG_JSON) > 256 * 1024
      || Buffer.byteLength(env.DZ23_ACP_TASK_PROFILES_JSON) > 16 * 1024) {
    throw new TypeError('ACP runtime environment exceeds the serialized size limit');
  }
  let profiles;
  let taskProfiles;
  try {
    profiles = JSON.parse(env.DZ23_ACP_PROFILE_CATALOG_JSON);
    taskProfiles = JSON.parse(env.DZ23_ACP_TASK_PROFILES_JSON);
  } catch {
    throw new TypeError('ACP runtime profile environment is not valid JSON');
  }
  return createTrustedDockerAcpMissionExecutor({cfg, projectId: env.DZ23_ACP_PROJECT_ID,
    profiles, taskProfiles, ...options});
}
