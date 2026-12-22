import test from 'node:test';
import assert from 'node:assert/strict';
import {cancelLocalMissionControl, validateLocalMissionControl} from '../src/mission-local-control.js';
import {missionStatus} from '../src/mission-manager.js';
import {ForbiddenError} from '../src/errors.js';
import {stack, waitFor} from './helpers-410.js';

const capability = 'a'.repeat(64);
const control = Object.freeze({projectId: 'parallax', missionId: 'local-task', ownerCapability: capability});

test('local mission control accepts only an exact immutable single-mission host capability', () => {
  assert.equal(validateLocalMissionControl(undefined), undefined);
  const validated = validateLocalMissionControl({...control});
  assert.deepEqual(validated, control);
  assert.equal(Object.isFrozen(validated), true);
  for (const invalid of [null, [], {}, {...control, extra: true}, {...control, projectId: '../outside'},
    {...control, missionId: 'bad value'}, {...control, ownerCapability: 'not-a-digest'}]) {
    assert.throws(() => validateLocalMissionControl(invalid), /valid single-mission host capability/);
  }
});

test('local mission cancellation fails closed when disabled, outside project scope or bound to another mission', async () => {
  const request = {project_id: 'parallax', mission_id: 'local-task', owner_capability: capability};
  await assert.rejects(cancelLocalMissionControl({}, null, request), {code: 'mission_local_control_denied'});
  await assert.rejects(cancelLocalMissionControl({}, control, request, {projectIds: new Set(['other'])}), error => {
    assert.ok(error instanceof ForbiddenError);
    assert.deepEqual(error.requiredScopes, ['project:access']);
    return true;
  });
  await assert.rejects(cancelLocalMissionControl({}, control, {...request, owner_capability: 'z'.repeat(64)}), {code: 'mission_local_control_denied'});
  await assert.rejects(cancelLocalMissionControl({}, control, {...request, mission_id: 'different'}), {code: 'mission_local_control_scope'});
  await assert.rejects(cancelLocalMissionControl({}, control, {...request, project_id: 'different'}), {code: 'mission_local_control_scope'});
});

test('authorized local mission cancellation cancels exactly the bound in-process mission', async t => {
  let markStarted;
  let receivedAbort;
  const started = new Promise(resolve => { markStarted = resolve; });
  const s = await stack(t, {cfg: {missionDeadlineMs: 300_000, delegateDeadlineMs: 300_000}, caller: async (_target, _messages, {signal}) => {
    markStarted();
    await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}));
    receivedAbort = true;
    throw Object.assign(new Error('cancelled'), {code: 'cancelled'});
  }});
  const projectId = 'parallax-local-control-test';
  const missionId = 'cancel-bound-job';
  const job = await s.tool('mission_start', {project_id: projectId, mission_id: missionId, goal: 'cancel locally', roles: ['qa'], max_iterations: 1});
  await started;
  const result = await cancelLocalMissionControl(s.memory,
    {projectId, missionId, ownerCapability: capability},
    {project_id: projectId, mission_id: missionId, owner_capability: capability},
    {projectIds: new Set([projectId])});
  assert.deepEqual(result, {job_id: job.job_id, status: 'cancelling', project_id: projectId, mission_id: missionId});
  assert.equal(receivedAbort, true);
  await waitFor(async () => (await missionStatus(s.memory, {job_id: job.job_id, project_id: projectId, mission_id: missionId})).status === 'cancelled');
});
