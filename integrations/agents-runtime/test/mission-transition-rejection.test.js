import test from 'node:test';
import assert from 'node:assert/strict';
import {ToolError} from '../src/errors.js';
import {assertPersistedJobTransition, canHandleTransitionRejection, isPersistedTransitionRejection} from '../src/mission-transition-rejection.js';
import {missionShutdown, missionStart} from '../src/mission-manager.js';
import {stack, waitFor} from './helpers-410.js';

test('only a callback validation rejection without other errors may be handled locally', () => {
  let rejection;
  try { assertPersistedJobTransition('completed', 'running'); }
  catch (error) { rejection = error; }
  assert.ok(isPersistedTransitionRejection(rejection));
  assert.equal(canHandleTransitionRejection(rejection, {}), true);
  const fenceError = new ToolError('mission_lease_lost', 'test');
  const persistenceError = new Error('uncertain write');
  assert.equal(canHandleTransitionRejection(rejection, {fenceError}), false);
  assert.equal(canHandleTransitionRejection(rejection, {persistenceError}), false);
  assert.equal(canHandleTransitionRejection(new ToolError('invalid_job_transition', 'test'), {}), false);
});

test('post-commit error with transition code retains uncertain persistence and lease', async t => {
  const s = await stack(t, {caller: async () => ({content: 'must not run'})});
  const mutate = s.memory.mutateMission.bind(s.memory);
  let injected = false;
  s.memory.mutateMission = async (...args) => {
    const result = await mutate(...args);
    if (!injected && result.job_state?.state === 'running') {
      injected = true;
      throw new ToolError('invalid_job_transition', 'synthetic post-commit failure');
    }
    return result;
  };
  await missionStart({memory: s.memory, router: s.router}, {
    project_id: 'p', mission_id: 'post-commit', goal: 'g', roles: ['qa'], max_iterations: 1
  });
  await waitFor(() => injected, {attempts: 1000, delay: 20});
  const shutdown = await missionShutdown({graceMs: 10_000});
  assert.equal(shutdown.settled, false);
  assert.equal(shutdown.pending.length, 1);
  const persisted = await s.memory.getMission('p', 'post-commit');
  assert.equal(persisted.job_state.state, 'running');
  assert.notEqual(persisted.lease_fence.released, true);
  assert.equal(s.calls.length, 0);
});
