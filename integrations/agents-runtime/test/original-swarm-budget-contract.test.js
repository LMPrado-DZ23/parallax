import test from 'node:test';
import assert from 'node:assert/strict';
import {stack, waitFor} from './helpers-410.js';
import {missionStart, missionStatus} from '../src/mission-manager.js';
import {claimMissionFence} from '../src/mission-fencing.js';
import {claimSwarmProviderDispatch} from '../src/mission-swarm-budget.js';

test('concurrent claims are bounded and stale fences cannot spend', async t => {
  const {memory, router} = await stack(t);
  await router.ensureMission('budget-project', 'budget-mission', 'goal');
  const token = 'fixture-owner';
  const fence = await claimMissionFence(memory, 'budget-project', 'budget-mission', token, new Date(Date.now() + 60_000).toISOString());
  const job = {id: 'job-test', project_id: 'budget-project', mission_id: 'budget-mission',
    fence: {epoch: fence.epoch, token}, providerCallLimit: 3, providerCallCount: 0};
  await memory.mutateMission(job.project_id, job.mission_id, current => ({...current,
    job_state: {job_id: job.id, state: 'running', provider_call_limit: 3, provider_calls_used: 0},
    loop_state: {job_id: job.id, provider_call_limit: 3, provider_calls_used: 0}}));
  const claims = await Promise.all(Array.from({length: 12}, () => claimSwarmProviderDispatch(memory, job)));
  assert.equal(claims.filter(Boolean).length, 3);
  assert.equal(job.providerCallCount, 3);
  const saved = await memory.getMission(job.project_id, job.mission_id);
  assert.equal(saved.job_state.provider_calls_used, 3);
  assert.equal(saved.loop_state.provider_calls_used, 3);
  await assert.rejects(claimSwarmProviderDispatch(memory, {...job, fence: {...job.fence, token: 'stale'}}),
    {code: 'mission_lease_lost'});
  await assert.rejects(claimSwarmProviderDispatch(memory, {...job, providerCallLimit: 4}), {code: 'mission_budget_invalid'});
});

test('native swarm charges workers and integration, fails safe at limit and binds idempotency', async t => {
  const s = await stack(t, {cfg: {memoryStore: 'sqlite-wal', maxConcurrency: 1}});
  const args = {project_id: 'swarm-project', mission_id: 'swarm-mission', goal: 'Inspect project',
    roles: ['architect'], max_iterations: 2, max_calls: 1, idempotency_key: 'swarm-budget-001'};
  const started = await missionStart({router: s.router, memory: s.memory}, args);
  await waitFor(async () => ['failed_safe', 'failed', 'awaiting_acceptance'].includes((await missionStatus(s.memory, {job_id: started.job_id})).status),
    {attempts: 3000, delay: 20});
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'failed_safe', JSON.stringify(status));
  assert.equal(status.reason, 'provider_call_limit_exceeded');
  assert.equal(s.calls.length, 1, 'only one router call reaches the local fake provider');
  const saved = await s.memory.getMission(args.project_id, args.mission_id);
  assert.equal(saved.job_state.provider_calls_used, 1);
  const replay = await missionStart({router: s.router, memory: s.memory}, args);
  assert.equal(replay.job_id, started.job_id);
  await assert.rejects(async () => missionStart({router: s.router, memory: s.memory}, {...args, max_calls: 3}), {code: 'idempotency_conflict'});
  assert.equal(s.calls.length, 1);
});

test('native limited swarm requires idempotency and a valid limit', async t => {
  const s = await stack(t);
  const args = {project_id: 'p', mission_id: 'm', goal: 'goal'};
  for (const extra of [{max_calls: 1}, {max_calls: 0, idempotency_key: 'valid-key'}, {max_calls: 101, idempotency_key: 'valid-key'}]) {
    await assert.rejects(async () => missionStart({router: s.router, memory: s.memory}, {...args, ...extra}), {code: 'invalid_argument'});
  }
  assert.equal(s.calls.length, 0);
});
