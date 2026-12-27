import crypto from 'node:crypto';
import {planHash, fullPlanHash} from './mission-dag.js';

const RETRY_DAG_ALLOWED = new Set(['done', 'pending', 'retry_wait']);
const RETRY_TASK_ALLOWED = new Set(['succeeded', 'ready', 'blocked', 'retry_wait']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function retryRecoverySnapshot(mission, projectId, missionId, validateMissionQueueSpec, {requireDue = true, allowFencedTakeover = false} = {}) {
  const queue = mission?.job_queue;
  if (!queue || !['retry_wait', 'claimed'].includes(queue.state) || queue.recoverable !== true ||
      queue.retry_recovery?.schema !== 1 || !queue.retry_recovery.spec ||
      !jsonEqual(queue.spec, queue.retry_recovery.spec)) return null;
  const envelope = queue.retry_recovery;
  const jobId = queue.job_id;
  if (typeof jobId !== 'string' || !jobId || mission.job_state?.job_id !== jobId || mission.job_state.state !== 'retry_wait' ||
      mission.job_state.plan_hash !== envelope.plan_hash ||
      mission.loop_state?.job_id !== jobId || mission.loop_state.status !== 'retry_wait' ||
      mission.loop_state.plan_hash !== envelope.plan_hash ||
      mission.dag_state?.job_id !== jobId || mission.dag_state.plan_hash !== envelope.plan_hash ||
      (mission.task_state?.job_id !== undefined && mission.task_state.job_id !== jobId) ||
      mission.task_state?.plan_hash !== envelope.plan_hash ||
      !Number.isSafeInteger(mission.sequence) || !Number.isSafeInteger(envelope.checkpoint_version) ||
      mission.task_state.checkpoint_version !== envelope.checkpoint_version) return null;

  let nodes;
  try { nodes = validateMissionQueueSpec(envelope.spec); } catch { return null; }
  if (!nodes || envelope.spec.plan_hash !== envelope.plan_hash ||
      planHash(nodes) !== envelope.plan_hash || typeof envelope.spec.deadline_at !== 'string' ||
      !Number.isFinite(Date.parse(envelope.spec.deadline_at)) || new Date(envelope.spec.deadline_at).toISOString() !== envelope.spec.deadline_at ||
      Date.parse(envelope.spec.deadline_at) <= Date.now() ||
      typeof envelope.next_attempt_at !== 'string' || !Number.isFinite(Date.parse(envelope.next_attempt_at)) ||
      (requireDue && Date.parse(envelope.next_attempt_at) > Date.now())) return null;
  if (mission.loop_state.deadline_at !== envelope.spec.deadline_at ||
      (mission.job_state.deadline_at !== undefined && mission.job_state.deadline_at !== envelope.spec.deadline_at)) return null;

  const dagNodes = mission.dag_state.nodes;
  const taskMap = mission.task_state.tasks;
  if (!dagNodes || typeof dagNodes !== 'object' || !taskMap || typeof taskMap !== 'object' ||
      !jsonEqual(Object.keys(dagNodes).sort(), nodes.map(node => node.id).sort()) ||
      !jsonEqual(Object.keys(taskMap).sort(), nodes.map(node => node.id).sort())) return null;

  const retries = [];
  for (const node of nodes) {
    const dag = dagNodes[node.id];
    const task = taskMap[node.id];
    if (!dag || !task || dag.id && dag.id !== node.id || task.task_id && task.task_id !== node.id ||
        !RETRY_DAG_ALLOWED.has(dag.status) || !RETRY_TASK_ALLOWED.has(task.state)) return null;
    const expectedTaskState = dag.status === 'done' ? 'succeeded' : dag.status === 'retry_wait' ? 'retry_wait' :
      (node.depends_on.every(id => dagNodes[id]?.status === 'done') ? 'ready' : 'blocked');
    if (task.state !== expectedTaskState || (task.plan_hash !== undefined && task.plan_hash !== envelope.plan_hash) ||
        !Number.isSafeInteger(task.generation) || task.generation < 1 ||
        (dag.generation !== undefined && dag.generation !== task.generation)) return null;
    if (dag.status !== 'retry_wait') continue;
    const attemptId = task.attempt_id;
    const dagAttemptId = dag.attempt_id;
    const generation = task.generation;
    if (typeof attemptId !== 'string' || !UUID.test(attemptId) || attemptId !== dagAttemptId || task.state !== 'retry_wait' ||
        task.attempt_status !== 'error_returned' || task.attempt_effect_outcome !== 'failed_before_effect' ||
        typeof task.next_attempt_at !== 'string' || !Number.isFinite(Date.parse(task.next_attempt_at)) ||
        Date.parse(task.next_attempt_at) > Date.parse(envelope.next_attempt_at) || !Number.isSafeInteger(task.attempts) ||
        task.attempts < 1 || task.attempts >= node.max_attempts || generation !== task.generation) return null;
    retries.push({task_id: node.id, task_attempt_id: attemptId, task_generation: generation});
  }
  const retryTimes = nodes.filter(node => dagNodes[node.id]?.status === 'retry_wait')
    .map(node => Date.parse(dagNodes[node.id].next_attempt_at));
  if (Math.max(...retryTimes) !== Date.parse(envelope.next_attempt_at)) return null;
  if (!retries.length || !Array.isArray(mission.task_attempts) || !Array.isArray(mission.provider_attempt_events)) return null;
  const jobProviderEvents = mission.provider_attempt_events.filter(event => event?.job_id === jobId);
  if (jobProviderEvents.some(event => event.schema !== 2 || typeof event.task_attempt_id !== 'string' ||
      !UUID.test(event.task_attempt_id) || !Number.isSafeInteger(event.task_generation) || event.task_generation < 1 ||
      event.plan_hash !== fullPlanHash(nodes) || typeof event.task_id !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(event.task_id) || typeof event.dag_task_id !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(event.dag_task_id))) return null;
  for (const event of jobProviderEvents) {
    const taskAttempt = mission.task_attempts.find(item => item?.attempt_id === event.task_attempt_id &&
      item.job_id === jobId && item.generation === event.task_generation && item.plan_hash === envelope.plan_hash &&
      item.task_id === event.dag_task_id && nodes.some(node => node.id === item.task_id));
    if (!taskAttempt) return null;
  }
  for (const retry of retries) {
    const matchingTaskAttempts = mission.task_attempts.filter(event => event?.attempt_id === retry.task_attempt_id);
    if (matchingTaskAttempts.length !== 2) return null;
    const [taskStarted, taskAttempt] = matchingTaskAttempts;
    const validTaskEvent = event => event.schema === 1 && event.job_id === jobId && event.task_id === retry.task_id &&
      event.generation === retry.task_generation && event.plan_hash === envelope.plan_hash &&
      event.attempt === taskMap[retry.task_id].attempts && Number.isSafeInteger(event.checkpoint_version) &&
      event.checkpoint_version >= 1 && event.checkpoint_version <= envelope.checkpoint_version &&
      (event.actor === undefined || event.actor === 'mission_dag') && Number.isFinite(Date.parse(event.occurred_at || event.at)) &&
      new Date(event.occurred_at || event.at).toISOString() === (event.occurred_at || event.at);
    if (!validTaskEvent(taskStarted) || !validTaskEvent(taskAttempt) || taskStarted.status !== 'started' ||
        taskAttempt.status !== 'error_returned' || taskAttempt.effect_outcome !== 'failed_before_effect' ||
        taskStarted.checkpoint_version >= taskAttempt.checkpoint_version) return null;

    const related = mission.provider_attempt_events.filter(event => event?.task_attempt_id === retry.task_attempt_id);
    if (!related.length) return null;
    const calls = new Map();
    for (const event of related) {
      if (event.schema !== 2 || event.task_attempt_id !== retry.task_attempt_id ||
          event.task_generation !== retry.task_generation || event.plan_hash !== fullPlanHash(nodes) ||
          event.dag_task_id !== retry.task_id ||
          event.job_id !== jobId || event.project_id !== projectId || event.mission_id !== missionId ||
          typeof event.provider_call_id !== 'string' || !UUID.test(event.provider_call_id) ||
          typeof event.task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(event.task_id) ||
          typeof event.attempt_id !== 'string' || !UUID.test(event.attempt_id) ||
          !['prepared', 'submitted', 'succeeded', 'failed_before_effect', 'unknown'].includes(event.state) ||
          !Number.isFinite(Date.parse(event.at)) || new Date(event.at).toISOString() !== event.at) return null;
      const events = calls.get(event.attempt_id) || [];
      if (events.length && ['provider_call_id', 'provider', 'model', 'role', 'task_attempt_id', 'task_generation', 'plan_hash', 'dag_task_id', 'job_id', 'task_id']
        .some(key => events[0][key] !== event[key])) return null;
      events.push(event);
      calls.set(event.attempt_id, events);
    }
    for (const events of calls.values()) {
      const states = events.map(event => event.state);
      if (states[0] !== 'prepared' || !['failed_before_effect'].includes(states.at(-1)) ||
          states.filter(state => ['succeeded', 'failed_before_effect', 'unknown'].includes(state)).length !== 1 ||
          states.some((state, index) => index > 0 && !({prepared: ['submitted', 'failed_before_effect'], submitted: ['failed_before_effect']}[states[index - 1]] || []).includes(state))) return null;
    }
  }
  if (queue.state === 'claimed') {
    const claim = queue.recovery_claim;
    const expectedRecoveryId = crypto.createHash('sha256').update(`${jobId}\0${envelope.plan_hash}\0${envelope.checkpoint_version}\0${retries.map(item => item.task_attempt_id).join(',')}`).digest('hex');
    const claimEpochMatches = claim?.lease_epoch === mission.lease_fence?.epoch ||
      (allowFencedTakeover && claim?.lease_epoch + 1 === mission.lease_fence?.epoch);
    if (claim?.schema !== 1 || claim.recovery_id !== expectedRecoveryId || !claimEpochMatches ||
        claim.checkpoint_version !== envelope.checkpoint_version ||
        !jsonEqual(claim.task_attempt_ids, retries.map(item => item.task_attempt_id))) return null;
  }
  const retryAttemptIds = new Set(retries.map(item => item.task_attempt_id));
  const retryTaskAttempts = mission.task_attempts.filter(event => retryAttemptIds.has(event?.attempt_id));
  const retryProviderEvents = mission.provider_attempt_events.filter(event => retryAttemptIds.has(event?.task_attempt_id));
  const evidenceHash = crypto.createHash('sha256').update(JSON.stringify({retryTaskAttempts, retryProviderEvents})).digest('hex');
  return {jobId, nodes, retries, envelope, envelopeJson: JSON.stringify(envelope),
    envelopeHash: crypto.createHash('sha256').update(JSON.stringify(envelope)).digest('hex'),
    evidenceHash,
    sequence: mission.sequence, queue: mission.job_queue, jobState: mission.job_state,
    loopState: mission.loop_state, dagState: mission.dag_state, taskState: mission.task_state,
    priorEpoch: Number(mission.lease_fence?.epoch) || 0, projectId, missionId};
}
