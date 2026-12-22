import test from 'node:test';
import assert from 'node:assert/strict';
import {projectReadOnlyMissionStatus} from '../src/read-only-mission-projection.js';

const firstJob = 'job-11111111-1111-4111-8111-111111111111';
const resumedJob = 'job-22222222-2222-4222-8222-222222222222';
const keyHash = 'a'.repeat(64);

test('read-only mission projection returns a bounded empty view for absent state', () => {
  assert.deepEqual(projectReadOnlyMissionStatus(null), {
    state: null,
    recent_events: [],
    journal_integrity: {invalid_lines: 0, last_seq: 0}
  });
});

test('read-only mission projection bounds text, validates usage and reports current and resumed job receipts', () => {
  const updatedAt = '2026-12-22T12:34:56.123Z';
  const result = projectReadOnlyMissionStatus({
    project_id: 'project-a', mission_id: 'mission-a', status: 'running', goal: 'g'.repeat(2_500), next_action: 'n'.repeat(2_500),
    updated_at: updatedAt, sequence: 8,
    usage: {calls: 2, failed_calls: -1, input_tokens: 10, output_tokens: 20, total_tokens: 30, cost_usd: 0.25, unknown_cost_calls: 1},
    acceptance_criteria: ['a'], completed_tasks: ['b', 'c'], active_tasks: [], blocked_tasks: ['d'],
    job_history: [{job_id: firstJob, state: 'superseded', resumed_as: resumedJob, idempotency: {key_sha256: keyHash}}],
    job_state: {job_id: resumedJob, state: 'running', idempotency: {key_sha256: keyHash}, superseded_by: firstJob},
    loop_state: {job_id: resumedJob, status: 'running'}
  });

  assert.equal(result.state.goal.length, 2_000);
  assert.equal(result.state.next_action.length, 2_000);
  assert.equal(result.state.updated_at, updatedAt);
  assert.deepEqual(result.state.usage, {calls: 2, failed_calls: 0, input_tokens: 10, output_tokens: 20,
    total_tokens: 30, cost_usd: 0.25, unknown_cost_calls: 1});
  assert.deepEqual(result.state.counts, {acceptance_criteria: 1, completed_tasks: 2, active_tasks: 0, blocked_tasks: 1});
  assert.deepEqual(result.state.job_receipts, [
    {project_id: 'project-a', mission_id: 'mission-a', job_id: firstJob, status: 'superseded', resumed_as: resumedJob, idempotency_key_sha256: keyHash},
    {project_id: 'project-a', mission_id: 'mission-a', job_id: resumedJob, status: 'running', resumed_as: firstJob, idempotency_key_sha256: keyHash}
  ]);
  assert.equal(result.state.job_receipts_truncated, false);
  assert.deepEqual(result.recent_events, []);
});

test('read-only mission projection marks malformed, mismatched and oversized receipt history as incomplete', () => {
  const history = Array.from({length: 33}, (_, index) => ({job_id: `job-${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`, state: 'completed'}));
  history.push({job_id: 'bad-id', state: 'unknown', idempotency: {}, resumed_as: 'also-bad'});
  const result = projectReadOnlyMissionStatus({
    project_id: 'p', mission_id: 'm', updated_at: 'not-a-date', sequence: -1,
    usage: {calls: Number.NaN, failed_calls: 1.5, input_tokens: -1, output_tokens: 0, total_tokens: 0, cost_usd: -0.1, unknown_cost_calls: 0},
    job_history: history, job_state: {job_id: 'bad-current', state: 'unknown', idempotency: {key_sha256: 'bad'}, resumed_as: 'bad'},
    loop_state: {job_id: resumedJob, status: 'not-a-state'},
    acceptance_criteria: 'not-an-array', completed_tasks: null, active_tasks: [], blocked_tasks: []
  });

  assert.equal(result.state.updated_at, undefined);
  assert.equal(result.state.usage.calls, 0);
  assert.equal(result.state.usage.failed_calls, 0);
  assert.equal(result.state.usage.cost_usd, null);
  assert.equal(result.state.sequence, -1);
  assert.deepEqual(result.state.counts, {acceptance_criteria: 0, completed_tasks: 0, active_tasks: 0, blocked_tasks: 0});
  assert.equal(result.state.job_receipts.length, 31);
  assert.ok(result.state.job_receipts.every(receipt => receipt.job_id !== 'bad-id' && receipt.job_id !== 'bad-current'));
  assert.equal(result.state.job_receipts_truncated, true);
});

test('read-only mission projection supports legacy loop state and flags malformed history containers', () => {
  const legacy = projectReadOnlyMissionStatus({project_id: 'p', mission_id: 'm', loop_state: {job_id: firstJob, status: 'iteration_completed'}});
  assert.deepEqual(legacy.state.job_receipts, [{project_id: 'p', mission_id: 'm', job_id: firstJob, status: 'running'}]);
  assert.equal(legacy.state.job_receipts_truncated, false);

  const malformed = projectReadOnlyMissionStatus({project_id: 'p', mission_id: 'm', job_history: {}, job_state: {job_id: firstJob, state: 'completed'}});
  assert.equal(malformed.state.job_receipts_truncated, true);
});
