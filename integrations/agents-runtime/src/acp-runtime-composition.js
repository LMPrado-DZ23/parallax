import path from 'node:path';
import {createDockerAcpDagExecutor} from './docker-acp-process.js';
import {createAcpProfileRegistry} from './acp-profile-registry.js';
import {createAcpNativeSessionResolver} from './acp-native-session-resolver.js';

const PROJECT_ID = /^parallax-[a-f0-9]{32}$/;
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const PROFILE_ID = /^[a-z0-9](?:[a-z0-9._-]{0,62})$/;

/**
 * Compose a mission executor from a main-process-bound project, immutable profile
 * catalog, and per-task opaque profile IDs. No command, argv, env or path is read
 * from a mission task. Provider API/OAuth credentials are deliberately absent.
 */
export function createTrustedDockerAcpMissionExecutor({cfg, projectId, profiles, taskProfiles, routeDecisionSha256, verifyProfile,
  createReader, createStagedFilesystem, createEgressNetwork, startAcpProcess, resolveContext, remove,
  hostPlatform, timeoutMs, budgetMs, deadlineMs, resolveNativeSession, nativeSessionHost, now} = {}) {
  if (!cfg || !PROJECT_ID.test(projectId ?? '') || !Array.isArray(cfg.workspaceRoots)
      || cfg.workspaceRoots.length !== 1 || typeof cfg.workspaceRoots[0] !== 'string'
      || !path.isAbsolute(cfg.workspaceRoots[0]) || path.resolve(cfg.workspaceRoots[0]) !== cfg.workspaceRoots[0]) {
    throw new TypeError('ACP mission composition requires one canonical workspace bound to a registered project');
  }
  if (resolveNativeSession !== undefined && typeof resolveNativeSession !== 'function') {
    throw new TypeError('Native session resolution must be supplied by the trusted host');
  }
  // Host callbacks are an in-process capability. Never construct them from environment
  // declarations, mission arguments, or provider credentials.
  if (nativeSessionHost !== undefined) {
    if (!nativeSessionHost || typeof nativeSessionHost !== 'object' || resolveNativeSession !== undefined) {
      throw new TypeError('Supply exactly one trusted native session binding');
    }
    resolveNativeSession = createAcpNativeSessionResolver({projectId,
      getHostBinding:nativeSessionHost.getHostBinding, vault:nativeSessionHost.vault,
      ttlMs:nativeSessionHost.ttlMs});
  }
  const scopedNativeSession = resolveNativeSession && (context => {
    if (context?.job?.project_id !== projectId) throw Object.assign(new Error('Native session project scope denied'), {code:'acp_project_scope_denied'});
    const session = resolveNativeSession(context);
    if (session && (typeof session.then === 'function' || session.project !== projectId)) {
      throw Object.assign(new Error('Native session scope does not match the registered project'), {code:'acp_project_scope_denied'});
    }
    return session;
  });
  if (!taskProfiles || typeof taskProfiles !== 'object' || Array.isArray(taskProfiles)
      || (Object.getPrototypeOf(taskProfiles) !== Object.prototype && Object.getPrototypeOf(taskProfiles) !== null)
      || Object.keys(taskProfiles).length < 2 || Object.keys(taskProfiles).length > 30) {
    throw new TypeError('ACP mission composition requires a bounded per-task profile map');
  }
  const selected = Object.create(null);
  for (const [taskId, profileValue] of Object.entries(taskProfiles)) {
    const profileIds = typeof profileValue === 'string' ? [profileValue] : profileValue;
    if (!TASK_ID.test(taskId) || !Array.isArray(profileIds) || profileIds.length < 1 || profileIds.length > 2
        || profileIds.some(profileId => typeof profileId !== 'string' || !PROFILE_ID.test(profileId))
        || new Set(profileIds).size !== profileIds.length) {
      throw new TypeError('ACP task profile map contains an invalid task or opaque profile ID');
    }
    selected[taskId] = [...profileIds];
  }
  const selectedIds = new Set(Object.values(selected).flat());
  const validDecision = typeof routeDecisionSha256 === 'string' && /^[a-f0-9]{64}$/.test(routeDecisionSha256);
  if ((routeDecisionSha256 !== undefined && !validDecision)
      || (Object.values(selected).some(ids => ids.length > 1) && !validDecision)) {
    throw new TypeError('ACP fallback routing requires the main-process-bound route decision fingerprint');
  }
  if (selectedIds.size < 2) throw new TypeError('Independent ACP execution requires at least two distinct runtime profiles');

  const registry = createAcpProfileRegistry({profiles, verifyProfile});
  const defaultRuntimeId = Object.values(selected)[0][0];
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
    if (acpNodes.some(node => !Number.isSafeInteger(node.max_attempts) || node.max_attempts < 1
        || node.max_attempts > selected[node.id].length)) {
      throw Object.assign(new Error('ACP mission attempt count exceeds the main-process-bound runtime candidates'), {code: 'acp_plan_invalid'});
    }
    const reviewers = acpNodes.filter(node => node.role === 'reviewer');
    const executors = acpNodes.filter(node => node.role !== 'reviewer');
    if (!reviewers.length || !executors.length
        || reviewers.some(reviewer => executors.some(executor => selected[reviewer.id].some(id => selected[executor.id].includes(id))))) {
      throw Object.assign(new Error('ACP mission requires a separate read-only reviewer using a different runtime profile'), {code: 'acp_reviewer_independence_required'});
    }
    const executorIds = new Set(executors.map(node => node.id));
    if (reviewers.some(reviewer => !Array.isArray(reviewer.depends_on)
        || [...executorIds].some(executorId => !reviewer.depends_on.includes(executorId)))) {
      throw Object.assign(new Error('Every ACP reviewer must depend on all executor tasks so staged proposals are available for audit'),
        {code: 'acp_reviewer_evidence_required'});
    }
    const candidates = selected[task.id];
    const attempt = task.attempt === undefined && candidates?.length === 1 ? 1 : task.attempt;
    if (!candidates || !Number.isSafeInteger(attempt) || attempt < 1 || attempt > candidates.length) {
      throw Object.assign(new Error('ACP task attempt has no main-process-approved runtime profile'), {code: 'acp_runtime_unavailable'});
    }
    return candidates[attempt - 1];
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

  const executor = createDockerAcpDagExecutor({cfg, runtimeId: defaultRuntimeId, resolveRuntimeId, resolveWorkspace,
    ...(scopedNativeSession ? {resolveNativeSession:scopedNativeSession} : {}),
    singleRouteOnly: Object.values(selected).every(ids => ids.length === 1),
    ...(routeDecisionSha256 ? {routeDecisionSha256} : {}),
    resolveRuntime, verifyRuntime, ...(createReader ? {createReader} : {}),
    ...(createStagedFilesystem ? {createStagedFilesystem} : {}), ...(createEgressNetwork ? {createEgressNetwork} : {}),
    ...(startAcpProcess ? {startAcpProcess} : {}), ...(resolveContext ? {resolveContext} : {}), ...(remove ? {remove} : {}),
    ...(hostPlatform ? {hostPlatform} : {}), ...(timeoutMs ? {timeoutMs} : {}), ...(budgetMs ? {budgetMs} : {}),
    ...(deadlineMs ? {deadlineMs} : {}), ...(now ? {now} : {})});
  executor.validateRouteEscalation = ({job, task, routeEscalation} = {}) => {
    if (!job || !task || !routeEscalation || !Array.isArray(selected[task.id]) || selected[task.id].length !== 2
        || !/^[a-f0-9]{64}$/.test(routeDecisionSha256 ?? '') || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(task.attempt_id ?? '')) return false;
    let primary;
    let fallback;
    try {
      primary = resolveRuntimeId({job, task: {...task, attempt: 1}});
      fallback = resolveRuntimeId({job, task: {...task, attempt: 2}});
    } catch { return false; }
    return routeEscalation.primary_profile_id === primary
      && routeEscalation.fallback_profile_id === fallback
      && routeEscalation.route_decision_sha256 === routeDecisionSha256
      && routeEscalation.fallback_attempt_id === `${task.attempt_id}:fallback`;
  };
  return executor;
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
  const routeDecisionSha256 = env.DZ23_ACP_ROUTE_DECISION_SHA256;
  if (routeDecisionSha256 !== undefined && (typeof routeDecisionSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(routeDecisionSha256))) {
    throw new TypeError('ACP route decision fingerprint is invalid');
  }
  return createTrustedDockerAcpMissionExecutor({cfg, projectId: env.DZ23_ACP_PROJECT_ID,
    profiles, taskProfiles, ...(routeDecisionSha256 ? {routeDecisionSha256} : {}), ...options});
}
