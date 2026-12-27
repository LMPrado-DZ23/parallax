import test from 'node:test';
import assert from 'node:assert/strict';
import {missionStart, missionPause, missionShutdown} from '../src/mission-manager.js';
import {stack} from './helpers-410.js';

function gate() {
  let open;
  const promise = new Promise(resolve => { open = resolve; });
  return {promise, open};
}

for (const state of ['awaiting_acceptance', 'paused']) {
  test(`shutdown waits for ${state} persistence after the in-memory transition`, async t => {
    const s = await stack(t);
    const entered = gate(), release = gate(), dispatched = gate(), finish = gate();
    const mutate = s.memory.mutateMission.bind(s.memory);
    s.memory.mutateMission = async (...args) => {
      let target;
      const [project, mission, update] = args;
      // Hold completion of the mutation that writes the requested state.
      const result = await mutate(project, mission, current => {
        const next = update(current);
        target = next.job_state?.state;
        return next;
      });
      if (target === state) {
        entered.open();
        await release.promise;
      }
      return result;
    };
    const router = {...s.router, swarmRun: async () => {
      dispatched.open();
      await finish.promise;
      return {workers: [], integration: {content: 'fixture'}};
    }};
    const started = await missionStart({router, memory: s.memory}, {
      project_id: 'shutdown-test', mission_id: state, goal: 'Test lifecycle', max_iterations: 1,
    });
    try {
      await dispatched.promise;
      if (state === 'paused') missionPause(started.job_id);
      finish.open();
      await entered.promise;
      assert.deepEqual(await missionShutdown({graceMs: 10}), {settled: false, pending: [started.job_id]});
      release.open();
      assert.deepEqual(await missionShutdown({graceMs: 120000}), {settled: true, pending: []});
      assert.equal((await s.memory.getMission('shutdown-test', state)).job_state.state, state);
    } finally {
      finish.open();
      release.open();
    }
  });
}

test('shutdown drains work registered during launch', async t => {
  const s = await stack(t);
  const entered = gate(), release = gate();
  const lock = s.memory.withMissionAdmissionLock.bind(s.memory);
  s.memory.withMissionAdmissionLock = async fn => {
    entered.open();
    await release.promise;
    return lock(fn);
  };
  const starting = missionStart({router: s.router, memory: s.memory}, {
    project_id: 'shutdown-test', mission_id: 'launch', goal: 'Test launch',
  });
  try {
    await entered.promise;
    assert.equal((await missionShutdown({graceMs: 10})).settled, false);
    const stopping = missionShutdown({graceMs: 120000});
    release.open();
    const started = await starting;
    assert.equal(started.status, 'cancelled');
    assert.deepEqual(await stopping, {settled: true, pending: []});
    assert.equal((await s.memory.getMission('shutdown-test', 'launch')).job_state.state, 'cancelled');
  } finally {
    release.open();
  }
});

test('pruning preserves terminal jobs with outstanding writes or persistence errors', async () => {
  const {pruneFinishedMissionJobs} = await import('../src/mission-local-operations.js');
  const jobs = new Map([
    ['writing', {id: 'writing', state: 'completed', inFlight: new Set([Promise.resolve()])}],
    ['failed-write', {id: 'failed-write', state: 'failed', persistenceError: new Error('write failed')}],
    ['old', {id: 'old', state: 'completed', inFlight: new Set()}],
    ['new', {id: 'new', state: 'completed', inFlight: new Set()}],
  ]);
  pruneFinishedMissionJobs(jobs, new Set(['completed', 'failed']), 1);
  assert.deepEqual([...jobs.keys()], ['writing', 'failed-write', 'new']);
});
