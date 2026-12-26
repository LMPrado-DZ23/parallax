import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {tempDir, stack} from './helpers-410.js';
import {nextResumeLineage} from '../src/mission-resume-lineage.js';
import {missionRecoverQueued} from '../src/mission-manager.js';

test('automatic queue recovery never dispatches a provider-limited job', async () => {
  for (const state of ['queued', 'retry_wait', 'claimed', 'running']) {
    const memory = {listProjects:async()=>['p'], listMissions:async()=>['m'],
      getMission:async()=>({job_queue:{state, job_id:'job-test', spec:{provider_call_limit:3}}})};
    const result = await missionRecoverQueued({memory, router:{cfg:{}}});
    assert.equal(result.started, 0);
  }
});

test('a live resume carries the original provider limit into its lineage', () => {
  const first = nextResumeLineage({id:'root', idempotency:{key_sha256:'a'.repeat(64),
    request_sha256:'b'.repeat(64)}, providerCallLimit:3}, 'root');
  assert.equal(first.provider_call_limit, 3);
  const second = nextResumeLineage({resumeLineage:first}, 'second');
  assert.equal(second.provider_call_limit, 3);
  assert.equal(second.generation, 2);
});

const exec = promisify(execFile);
const worker = fileURLToPath(new URL('../test-fixtures/persisted-resume-worker.mjs', import.meta.url));
test('successive restarts preserve lineage, completed tasks and the original call limit', {timeout:300000}, async t => {
  const root = await tempDir(t);
  const run = async (...args) => JSON.parse((await exec(process.execPath, [worker, ...args], {timeout:180000})).stdout.trim().split('\n').at(-1));
  const first = await run('start', root);
  assert.deepEqual(first.calls, ['work']);
  const second = await run('resume-one', root, first.job_id);
  assert.equal(second.rejected, true);
  assert.equal(second.budgetRejected, true);
  assert.equal(second.missingLimitRejected, true);
  assert.equal(second.scopeRejected, true);
  assert.notEqual(second.job_id, first.job_id);
  assert.deepEqual(second.calls, ['review']);
  assert.equal(second.resumes_job_id, first.job_id);
  assert.equal(second.history.find(item => item.job_id === first.job_id)?.superseded_by, second.job_id);
  assert.equal(second.status, 'paused');
  assert.equal(second.lineage.generation, 1);
  assert.equal(second.used, 2);
  const third = await run('resume-two', root, second.job_id);
  assert.equal(third.rejected, true);
  assert.equal(third.budgetRejected, true);
  assert.equal(third.missingLimitRejected, true);
  assert.equal(third.scopeRejected, true);
  assert.deepEqual(third.calls, ['finish']);
  assert.equal(third.resumes_job_id, second.job_id);
  assert.equal(third.lineage.root_job_id, first.job_id);
  assert.equal(third.lineage.generation, 2);
  assert.equal(third.lineage.provider_calls_used, 3);
  assert.equal(third.limit, 3);
  assert.equal(third.used, 3);
  assert.ok(['completed','awaiting_acceptance'].includes(third.status), JSON.stringify(third));
});

test('an explicitly bound DAG does not fall back to a different provider', {timeout:180000}, async t => {
  const s = await stack(t, {caller:async () => { throw new Error('local provider unavailable'); }});
  await assert.rejects(s.router.delegate({project_id:'project',mission_id:'bound',prompt:'local test',
    target:'p1:m',strictTarget:true,disableProviderRetries:true}));
  assert.ok(s.calls.length > 0);
  assert.ok(s.calls.every(call => call.target === 'p1:m'), JSON.stringify(s.calls));
});
