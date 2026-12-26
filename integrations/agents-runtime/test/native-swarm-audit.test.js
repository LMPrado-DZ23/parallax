import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {stack, waitFor} from './helpers-410.js';
import {claimMissionFence, releaseMissionFence} from '../src/mission-fencing.js';
import {missionRecoverQueued, missionStatus, missionStart} from '../src/mission-manager.js';
import {ProviderError} from '../src/provider-errors.js';
import {MAX_PROVIDER_DISPATCHES_PER_TASK} from '../src/constants.js';
import {missionIdempotencyRecord} from '../src/mission-idempotency.js';
import {planHash, validatePlan} from '../src/mission-dag.js';

async function queued(s, {limit = 2, mutate = x => x, live = false} = {}) {
  const project_id = 'recovery-project', mission_id = crypto.randomUUID(), id = 'job-' + crypto.randomUUID();
  await s.router.ensureMission(project_id, mission_id, 'goal');
  const token = crypto.randomUUID();
  const fence = await claimMissionFence(s.memory, project_id, mission_id, token, new Date(Date.now() + 600000).toISOString());
  const at = new Date().toISOString();
  const spec = {schema: 1, goal: 'goal', roles: ['architect'], routing_strategy: 'first', acceptance_criteria: [],
    max_iterations: 1, deadline_at: new Date(Date.now() + 600000).toISOString(), provider_call_limit: limit};
  const idempotency = missionIdempotencyRecord({...spec, idempotency_key: 'fixture-key', max_calls: limit},
    project_id, mission_id, null);
  await s.memory.mutateMission(project_id, mission_id, current => mutate({...current,
    job_state: {job_id: id, state: 'queued', iteration: 0, lease_epoch: fence.epoch, idempotency,
      max_iterations: spec.max_iterations, deadline_at: spec.deadline_at,
      provider_call_limit: limit, provider_calls_used: 0},
    loop_state: {job_id: id, status: 'queued', iteration: 0, max_iterations: spec.max_iterations,
      deadline_at: spec.deadline_at, provider_call_limit: limit, provider_calls_used: 0},
    job_queue: {schema: 1, job_id: id, state: 'queued', recoverable: true, queued_at: at, spec}}));
  if (!live) await releaseMissionFence(s.memory, project_id, mission_id, token);
  return {project_id, mission_id, id, spec};
}

test('AUD-01 recovers a queued limited swarm with original limit and new fence', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal', maxConcurrency: 1}});
  const q = await queued(s);
  const result = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(result.started, 1, JSON.stringify(result));
  await waitFor(async () => ['failed_safe', 'failed', 'awaiting_acceptance', 'completed'].includes(
    (await missionStatus(s.memory, {job_id: q.id, project_id: q.project_id, mission_id: q.mission_id})).status),
    {attempts: 100, delay: 20}).catch(async error => {
      const m = await s.memory.getMission(q.project_id, q.mission_id);
      throw new Error(JSON.stringify({status: await missionStatus(s.memory, {job_id: q.id, project_id: q.project_id, mission_id: q.mission_id}),
        job: m.job_state, loop: m.loop_state, queue: m.job_queue?.state, calls: s.calls.length}), {cause: error});
    });
  const m = await s.memory.getMission(q.project_id, q.mission_id);
  assert.equal(m.job_state.provider_call_limit, 2);
  assert.equal(m.job_state.provider_calls_used, 2);
  assert.equal(s.calls.length, 2);
  assert.equal(m.job_state.idempotency.key_sha256, missionIdempotencyRecord({idempotency_key: 'fixture-key'},
    q.project_id, q.mission_id, null).key_sha256);
  assert.ok(m.job_state.lease_epoch > 1);
});

test('AUD-01 refuses inconsistent, dispatched and live-owned queues', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal', maxMissionJobs: 10}});
  const bad = [
    m => ({...m, job_state: {...m.job_state, provider_call_limit: 9}}),
    m => ({...m, loop_state: {...m.loop_state, provider_calls_used: 1}}),
    m => ({...m, provider_attempt_events: [{job_id: m.job_state.job_id, state: 'prepared'}]}),
    m => ({...m, loop_state: {...m.loop_state, iteration: 1}})
  ];
  for (const mutate of bad) await queued(s, {mutate});
  await queued(s, {live: true});
  const result = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(result.started, 0);
  assert.equal(result.blocked, bad.length);
  assert.ok(result.busy >= 1);
  assert.equal(s.calls.length, 0);
});

test('AUD-01-R1 refuses a swarm queue rewritten as a valid DAG', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal'}});
  const nodes = validatePlan({nodes: [{id: 'a', role: 'architect', prompt: 'work', depends_on: []}]});
  await queued(s, {mutate: m => ({...m, job_queue: {...m.job_queue, spec: {
    ...m.job_queue.spec, nodes, plan_hash: planHash(nodes), resume_plan: false,
  }}})});
  const result = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(result.started, 0);
  assert.equal(result.blocked, 1);
  assert.equal(s.calls.length, 0);
});

test('AUD-01-R2 refuses changes to the admitted swarm intent', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal', maxMissionJobs: 10}});
  const changes = [
    {goal: 'different goal'},
    {roles: ['security']},
    {routing_strategy: 'provider_diversity'},
    {acceptance_criteria: ['different criterion']},
    {max_iterations: 2},
    {provider_call_limit: 3},
    {deadline_at: new Date(Date.now() + 900000).toISOString()},
  ];
  for (const change of changes) await queued(s, {mutate: m => ({...m,
    job_queue: {...m.job_queue, spec: {...m.job_queue.spec, ...change}},
  })});
  const result = await missionRecoverQueued({router: s.router, memory: s.memory});
  assert.equal(result.started, 0);
  assert.equal(result.blocked, changes.length);
  assert.equal(s.calls.length, 0);
});

test('AUD-02 shared reservation cannot bypass per-delegate retry cap', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal', maxRetries: 8}, caller: async target => {
    throw new ProviderError({kind: 'provider_unavailable', provider: target.name, model: target.model,
      status: 503, effectOutcome: 'failed_before_effect'});
  }});
  let reservations = 0;
  await s.router.delegate({project_id: 'cap-project', mission_id: 'cap-mission', goal: 'goal', role: 'worker',
    target: 'p1:m', strictTarget: true, claimProviderDispatch: async () => { reservations++; return true; }})
    .catch(error => assert.equal(error.code, 'provider_dispatch_limit_exceeded'));
  assert.equal(s.calls.length, MAX_PROVIDER_DISPATCHES_PER_TASK);
  assert.equal(reservations, MAX_PROVIDER_DISPATCHES_PER_TASK);
});

test('AUD-02 shared denial prevents dispatch even with local capacity', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal'}});
  await assert.rejects(s.router.delegate({project_id: 'deny-project', mission_id: 'deny-mission',
    goal: 'goal', role: 'worker', claimProviderDispatch: async () => false}), {code: 'provider_dispatch_limit_exceeded'});
  assert.equal(s.calls.length, 0);
});
