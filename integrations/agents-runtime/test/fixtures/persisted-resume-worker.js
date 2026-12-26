import {createHash} from 'node:crypto';
import {ProjectMemory} from '../../src/memory.js';
import {missionStart, missionPause, missionResumePersisted, missionStatus} from '../../src/mission-manager.js';
import {waitFor} from '../helpers-410.js';
import {createMcpHandler} from '../../src/mcp.js';
import {createRpcProcessor} from '../../src/rpc.js';

const [mode, root, jobId] = process.argv.slice(2);
const memory = new ProjectMemory(root, {durableWrites:false});
const calls = [];
let release;
const gate = new Promise(resolve => { release = resolve; });
const router = {cfg:{missionDeadlineMs:300000}, delegate:async args => {
  if (!await args.claimProviderDispatch()) throw new Error('dispatch limit');
  calls.push(args.task_id);
  if ((mode === 'start' && args.task_id === 'work') || (mode === 'resume-one' && args.task_id === 'review')) await gate;
  if (args.target !== (args.task_id === 'work' ? 'p1:m' : 'p2:m')) throw new Error('target binding lost');
  return {content:'local result', provider:'local', model:'test'};
}};
const deps = {memory, router};
const scope = {project_id:'project', mission_id:'mission'};
if (mode === 'start') {
  const job = await missionStart(deps, {...scope, goal:'local work', idempotency_key:'local-key-001',
    max_calls:3, plan:{nodes:[{id:'work',role:'worker',prompt:'work',target:'p1:m'},
      {id:'review',role:'reviewer',prompt:'review',target:'p2:m',depends_on:['work']},
      {id:'finish',role:'worker',prompt:'finish',target:'p2:m',depends_on:['review']}]}});
  await waitFor(() => calls.includes('work'), {attempts:1200, delay:25});
  missionPause(job.job_id);
  release();
  await waitFor(async () => (await missionStatus(memory, {job_id:job.job_id, ...scope})).status === 'paused', {attempts:1200, delay:25});
  console.log(JSON.stringify({job_id:job.job_id, calls}));
} else {
  const keyHash = createHash('sha256').update('local-key-001').digest('hex');
  let rejected = false;
  try { await missionResumePersisted(deps, {...scope, job_id:jobId, idempotency_key_sha256:'0'.repeat(64)}); }
  catch { rejected = true; }
  let budgetRejected = false;
  try { await missionResumePersisted(deps, {...scope, job_id:jobId, idempotency_key_sha256:keyHash, max_calls:4}); }
  catch (error) { budgetRejected = error.code === 'mission_reconciliation_required'; }
  let missingLimitRejected = false;
  try { await missionResumePersisted(deps, {...scope, job_id:jobId, idempotency_key_sha256:keyHash}); }
  catch (error) { missingLimitRejected = error.code === 'mission_reconciliation_required'; }
  const processor = createRpcProcessor(createMcpHandler(router, memory));
  const invoke = async (ctx, max_calls) => (await processor({jsonrpc:'2.0', id:1, method:'tools/call',
    params:{name:'mission_resume', arguments:{...scope, job_id:jobId, idempotency_key_sha256:keyHash, max_calls}}}, ctx)).response;
  const forbidden = await invoke({projectIds:new Set(['other'])}, 3);
  const scopeRejected = Boolean(forbidden.error || forbidden.result?.isError);
  const response = await invoke({}, 3);
  if (response.error || response.result.isError) throw new Error(JSON.stringify(response));
  const job = response.result.structuredContent;
  if (mode === 'resume-one') {
    await waitFor(() => calls.includes('review'), {attempts:1200, delay:25});
    missionPause(job.job_id);
    release();
    await waitFor(async () => (await missionStatus(memory, {job_id:job.job_id, ...scope})).status === 'paused', {attempts:1200, delay:25});
  } else {
    await waitFor(async () => ['completed','awaiting_acceptance','failed'].includes((await missionStatus(memory, {job_id:job.job_id, ...scope})).status), {attempts:1200, delay:25});
  }
  const state = await memory.getMission(scope.project_id, scope.mission_id);
  console.log(JSON.stringify({job_id:job.job_id, calls, rejected, budgetRejected, missingLimitRejected, scopeRejected,
    lineage:state.job_state.resume_lineage, limit:state.job_state.provider_call_limit, used:state.job_state.provider_calls_used, status:state.job_state.state,
    resumes_job_id:state.job_state.resumes_job_id, history:state.job_history}));
}
