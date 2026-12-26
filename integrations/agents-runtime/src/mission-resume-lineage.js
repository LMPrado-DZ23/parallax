import crypto from 'node:crypto';
import {ToolError} from './errors.js';
import {planHash} from './mission-dag.js';
import {validateMissionQueueSpec} from './mission-queue-spec.js';
import {missionIdempotencyRecord} from './mission-idempotency.js';

const MAX_RESUME_GENERATIONS = 100;

export function countDagDispatches(dag) {
  if (!dag || typeof dag !== 'object' || Array.isArray(dag)) throw new ToolError('mission_reconciliation_required', 'Missing task dispatch counters');
  let total = 0;
  for (const task of Object.values(dag)) {
    if (!Number.isSafeInteger(task.provider_dispatches) || task.provider_dispatches < 0) {
      throw new ToolError('mission_reconciliation_required', 'Invalid task dispatch counter');
    }
    total += task.provider_dispatches;
  }
  if (!Number.isSafeInteger(total)) throw new ToolError('mission_reconciliation_required', 'Invalid total dispatch counter');
  return total;
}

export function nextResumeLineage(old, parentId) {
  const previous = old.resumeLineage;
  const generation = previous ? previous.generation + 1 : 1;
  if (generation > MAX_RESUME_GENERATIONS) throw new ToolError('mission_reconciliation_required', 'Resume generation limit reached');
  const root = previous || {schema:1, root_job_id:old.id, root_key_sha256:old.idempotency?.key_sha256,
    root_request_sha256:old.idempotency?.request_sha256, root_resume_plan:old.resume_plan === true,
    ...(old.providerCallLimit !== undefined ? {provider_call_limit:old.providerCallLimit} : {})};
  return {schema:1, root_job_id:root.root_job_id, root_key_sha256:root.root_key_sha256,
    root_request_sha256:root.root_request_sha256, root_resume_plan:root.root_resume_plan,
    generation, parent_job_id:parentId,
    ...(root.provider_call_limit !== undefined ? {provider_call_limit:root.provider_call_limit} : {})};
}

// Only an explicitly scoped, internally fenced paused DAG may be recovered.
// The checkpoint and original request digest are rechecked inside the fenced write.
function validateResumeRoot(mission) {
  const state = mission?.job_state;
  const reject = () => { throw new ToolError('mission_reconciliation_required', 'Mission resume lineage is invalid'); };
  const lineage = state?.resume_lineage;
  if (!lineage) {
    if (!state?.idempotency || state.resumes_job_id) reject();
    return {schema:1, root_job_id:state.job_id, root_key_sha256:state.idempotency.key_sha256,
      root_request_sha256:state.idempotency.request_sha256, root_resume_plan:mission.job_queue?.spec?.resume_plan === true,
      generation:0, ...(state.provider_call_limit !== undefined ? {provider_call_limit:state.provider_call_limit} : {})};
  }
  const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  if (lineage.schema !== 1 || !hash(lineage.root_key_sha256) || !hash(lineage.root_request_sha256) ||
      typeof lineage.root_resume_plan !== 'boolean' || !Number.isSafeInteger(lineage.generation) ||
      lineage.generation < 1 || lineage.generation > MAX_RESUME_GENERATIONS ||
      !Number.isSafeInteger(lineage.provider_calls_used) || lineage.provider_calls_used < 0 ||
      (lineage.provider_call_limit !== undefined && (!Number.isSafeInteger(lineage.provider_call_limit) ||
        lineage.provider_call_limit < 1 || lineage.provider_call_limit > 100 || lineage.provider_calls_used > lineage.provider_call_limit))) reject();
  const history = Array.isArray(mission.job_history) ? mission.job_history : [];
  const byId = new Map(history.map(item => [item.job_id, item]));
  if (byId.size !== history.length) reject();
  let current = state;
  for (let generation = lineage.generation; generation > 0; generation--) {
    const link = current.resume_lineage;
    if (!link || link.generation !== generation || link.root_job_id !== lineage.root_job_id ||
        link.root_key_sha256 !== lineage.root_key_sha256 || link.root_request_sha256 !== lineage.root_request_sha256 ||
        link.root_resume_plan !== lineage.root_resume_plan || link.parent_job_id !== current.resumes_job_id) reject();
    const parent = byId.get(current.resumes_job_id);
    if (!parent || parent.state !== 'superseded' || parent.superseded_by !== current.job_id ||
        (parent.provider_call_limit !== undefined && parent.provider_call_limit !== lineage.provider_call_limit) ||
        (parent.resume_lineage?.provider_calls_used !== undefined && parent.resume_lineage.provider_calls_used > lineage.provider_calls_used)) reject();
    current = parent;
  }
  if (current.job_id !== lineage.root_job_id || current.idempotency?.key_sha256 !== lineage.root_key_sha256 ||
      current.idempotency?.request_sha256 !== lineage.root_request_sha256 || current.resumes_job_id ||
      (current.provider_call_limit !== undefined && current.provider_call_limit !== lineage.provider_call_limit)) reject();
  return lineage;
}

export function validatePersistedResume(mission, expected) {
  const {jobId, keyHash, requestHash, checkpointVersion, specHash} = expected;
  const state = mission?.job_state, queue = mission?.job_queue, checkpoint = mission?.task_state;
  const reject = () => { throw new ToolError('mission_reconciliation_required', 'Paused mission checkpoint cannot be safely recovered'); };
  const lineage = validateResumeRoot(mission);
  if (crypto.createHash('sha256').update(JSON.stringify(state?.resume_lineage ?? null)).digest('hex') !== expected.lineageHash) reject();
  if (!state || state.job_id !== jobId || state.state !== 'paused' || lineage.root_key_sha256 !== keyHash ||
      lineage.root_request_sha256 !== requestHash || !queue || queue.job_id !== jobId || queue.state !== 'paused' ||
      queue.recoverable !== true || !queue.spec || !checkpoint || checkpoint.schema !== 1 ||
      !Number.isSafeInteger(checkpoint.checkpoint_version) || checkpoint.checkpoint_version < 1 ||
      mission.dag_state?.job_id !== jobId || mission.dag_state?.plan_hash !== state.plan_hash ||
      checkpoint.checkpoint_version !== checkpointVersion || checkpoint.plan_hash !== state.plan_hash ||
      queue.spec.plan_hash !== state.plan_hash || queue.spec.redrive || !state.deadline_at ||
      queue.spec.deadline_at !== state.deadline_at || Date.parse(state.deadline_at) <= Date.now()) reject();
  const spec = queue.spec;
  if (spec.provider_call_limit !== lineage.provider_call_limit || state.provider_call_limit !== lineage.provider_call_limit) reject();
  if (crypto.createHash('sha256').update(JSON.stringify(spec)).digest('hex') !== specHash) reject();
  const nodes = validateMissionQueueSpec(spec);
  if (!nodes || planHash(nodes) !== spec.plan_hash) reject();
  // Project and mission identifiers are supplied by the caller below, not stored in JobState.
  const request = {project_id:expected.projectId, mission_id:expected.missionId, goal:spec.goal,
    acceptance_criteria:spec.acceptance_criteria, roles:spec.roles, routing_strategy:spec.routing_strategy,
    resume_plan:lineage.root_resume_plan, idempotency_key:'placeholder'};
  if (missionIdempotencyRecord(request, expected.projectId, expected.missionId, nodes).request_sha256 !== requestHash) reject();
  const tasks = checkpoint.tasks;
  if (!tasks || typeof tasks !== 'object' || Array.isArray(tasks) || Object.keys(tasks).length !== nodes.length ||
      nodes.some(node => !tasks[node.id] || !['succeeded','ready','blocked'].includes(tasks[node.id].state) ||
        (tasks[node.id].state !== 'succeeded' && ((tasks[node.id].attempts || 0) !== 0 ||
          (tasks[node.id].provider_dispatches || 0) !== 0)))) reject();
  const used = countDagDispatches(tasks);
  if (state.resume_lineage && state.resume_lineage.provider_calls_used !== used) reject();
  if (state.provider_call_limit !== undefined && state.provider_calls_used !== used) reject();
  const events = new Map();
  for (const event of mission.provider_attempt_events || []) events.set(event.attempt_id, event);
  if ([...events.values()].some(event => event.schema === 2 && ['prepared','submitted','unknown'].includes(event.state))) reject();
  return {spec, nodes};
}

export async function resumePersistedMission(deps, {project_id, mission_id, job_id, idempotency_key_sha256, max_calls}, {jobs, launch, now}) {
  if (typeof project_id !== 'string' || typeof mission_id !== 'string' ||
      !/^job-[0-9a-f-]{36}$/i.test(job_id || '') || !/^[a-f0-9]{64}$/.test(idempotency_key_sha256 || '') ||
      jobs.has(job_id)) throw new ToolError('invalid_argument', 'Persisted resume requires an absent job and exact scoped identity');
  const mission = await deps.memory.getMission(project_id, mission_id);
  const spec = mission?.job_queue?.spec;
  const root = validateResumeRoot(mission);
  const expected = {projectId:project_id, missionId:mission_id, jobId:job_id, keyHash:idempotency_key_sha256,
    requestHash:root.root_request_sha256,
    lineageHash:crypto.createHash('sha256').update(JSON.stringify(mission?.job_state?.resume_lineage ?? null)).digest('hex'),
    checkpointVersion:mission?.task_state?.checkpoint_version,
    specHash:spec && crypto.createHash('sha256').update(JSON.stringify(spec)).digest('hex')};
  const {nodes} = validatePersistedResume(mission, expected);
  if (max_calls !== undefined && nodes.some(node => !node.target)) {
    throw new ToolError('mission_reconciliation_required', 'Provider recovery requires persisted target bindings');
  }
  if (max_calls !== undefined && (!Number.isSafeInteger(max_calls) || max_calls < 1 || max_calls > 100)) {
    throw new ToolError('invalid_argument', 'Invalid persisted provider call limit');
  }
  if (root.provider_call_limit !== max_calls) {
    throw new ToolError('mission_reconciliation_required', 'Persisted provider call limit cannot be changed or omitted');
  }
  const counts = Object.values(mission.task_state.tasks).map(task => task.provider_dispatches);
  if (max_calls !== undefined && counts.some(count => !Number.isSafeInteger(count) || count < 0)) {
    throw new ToolError('mission_reconciliation_required', 'Persisted provider dispatch count is unavailable');
  }
  const used = counts.reduce((sum, count) => sum + (Number.isSafeInteger(count) ? count : 0), 0);
  if (max_calls !== undefined && used >= max_calls) throw new ToolError('budget_exceeded', 'Persisted provider call limit is exhausted');
  const lineage = nextResumeLineage({resumeLineage:root}, job_id);
  if (max_calls !== undefined) lineage.provider_call_limit = max_calls;
  return launch(deps, {id:`job-${crypto.randomUUID()}`, project_id, mission_id, goal:spec.goal, nodes,
    plan_hash:spec.plan_hash, resume_plan:true, roles:spec.roles, routing_strategy:spec.routing_strategy,
    acceptance_criteria:spec.acceptance_criteria, max_iterations:spec.max_iterations, deadline_at:spec.deadline_at,
    iteration:0, repeats:0, state:'queued', resumed:true, resumes_job_id:job_id, persistedResume:expected,
    tests_baseline:JSON.stringify(mission.tests || {}),
    resumeLineage:lineage, providerCallCount:used, ...(max_calls !== undefined ? {providerCallLimit:max_calls} : {}),
    started_at:now(), controller:new AbortController(), pauseRequested:false});
}
