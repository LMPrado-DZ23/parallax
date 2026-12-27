import test from 'node:test';
import assert from 'node:assert/strict';
import {missionStart, missionShutdown, missionStatus} from '../src/mission-manager.js';
import {ToolError} from '../src/errors.js';
import {stack} from './helpers-410.js';

function gate() {
  let open;
  const promise = new Promise(resolve => { open = resolve; });
  return {promise, open};
}

test('a cancelled admission is not a persistence failure', async t => {
  const s = await stack(t);
  const entered = gate(), release = gate();
  const lock = s.memory.withMissionAdmissionLock.bind(s.memory);
  s.memory.withMissionAdmissionLock = async fn => {
    await lock(fn);
    entered.open();
    await release.promise;
    throw new ToolError('cancelled', 'Admission cancelled after its write');
  };
  const starting = missionStart({router: s.router, memory: s.memory}, {
    project_id: 'shutdown-errors', mission_id: 'cancelled-admission', goal: 'Local cancellation',
  });
  const rejected = assert.rejects(starting, {code: 'cancelled'});
  try {
    await entered.promise;
    const stopping = missionShutdown({graceMs: 120000});
    release.open();
    await rejected;
    assert.deepEqual(await stopping, {settled: true, pending: []});
    const mission = await s.memory.getMission('shutdown-errors', 'cancelled-admission');
    assert.equal(mission.lease_fence.released, true);
    assert.equal(mission.job_state.state, 'queued');
  } finally { release.open(); }
});

test('fence release failure remains visible and shutdown is unconfirmed', async t => {
  const s = await stack(t);
  const failed = gate();
  const mutate = s.memory.mutateMission.bind(s.memory);
  s.memory.mutateMission = (project, mission, update) => mutate(project, mission, current => {
    const next = update(current);
    if (next.lease_fence?.released && !current.lease_fence?.released) {
      failed.open();
      throw new ToolError('mission_lease_denied', 'Injected fence release failure');
    }
    return next;
  });
  const started = await missionStart({router: {...s.router, swarmRun: async () => ({workers: [], integration: {content: 'fixture'}})}, memory: s.memory}, {
    project_id: 'shutdown-errors', mission_id: 'fence-release', goal: 'Local fence failure', max_iterations: 1,
  });
  await failed.promise;
  await assert.rejects(missionStatus(s.memory, {job_id: started.job_id}), {code: 'mission_lease_denied'});
  const result = await missionShutdown({graceMs: 120000});
  assert.equal(result.settled, false);
  assert.ok(result.pending.includes(started.job_id));
  assert.notEqual((await s.memory.getMission('shutdown-errors', 'fence-release')).lease_fence.released, true);
});

test('a committed write with a lost acknowledgement remains unconfirmed', async t => {
  const s = await stack(t);
  const failed = gate();
  const mutate = s.memory.mutateMission.bind(s.memory);
  s.memory.mutateMission = async (project, mission, update) => {
    let target;
    const result = await mutate(project, mission, current => {
      const next = update(current);
      target = next.job_state?.state;
      return next;
    });
    if (target === 'awaiting_acceptance') {
      failed.open();
      throw new Error('Injected lost write acknowledgement');
    }
    return result;
  };
  const started = await missionStart({router: {...s.router, swarmRun: async () => ({workers: [], integration: {content: 'fixture'}})}, memory: s.memory}, {
    project_id: 'shutdown-errors', mission_id: 'lost-ack', goal: 'Local write failure', max_iterations: 1,
  });
  await failed.promise;
  await assert.rejects(missionStatus(s.memory, {job_id: started.job_id}), /lost write acknowledgement/);
  const result = await missionShutdown({graceMs: 120000});
  assert.equal(result.settled, false);
  assert.ok(result.pending.includes(started.job_id));
  const persisted = await s.memory.getMission('shutdown-errors', 'lost-ack');
  assert.equal(persisted.job_state.state, 'awaiting_acceptance');
  assert.notEqual(persisted.lease_fence.released, true);
});
