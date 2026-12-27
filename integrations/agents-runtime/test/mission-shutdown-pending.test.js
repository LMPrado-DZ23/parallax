import test from 'node:test';
import assert from 'node:assert/strict';
import {createMissionLocalOperations} from '../src/mission-local-operations.js';

test('shutdown reports only jobs still pending when the grace period expires', async () => {
  let finishSlowJob;
  const slowSettled = new Promise(resolve => { finishSlowJob = resolve; });
  const makeJob = (id, settled) => ({
    id, state: 'running', controller: new AbortController(),
    launchReady: Promise.resolve({started: true}), settled,
  });
  const jobs = new Map([
    ['finished', makeJob('finished', Promise.resolve())],
    ['slow', makeJob('slow', slowSettled)],
  ]);
  const {missionShutdown} = createMissionLocalOperations({
    jobs, activeStates: new Set(['running']), terminalStates: new Set(),
  });
  try {
    const result = await missionShutdown({graceMs: 10});
    assert.deepEqual(result, {settled: false, pending: ['slow']});
    assert.equal(jobs.get('finished').controller.signal.aborted, true);
    assert.equal(jobs.get('slow').controller.signal.aborted, true);
  } finally {
    finishSlowJob();
  }
});
