import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {stack, waitFor} from './helpers-410.js';
import {initialDagState, planHash, runDag, validatePlan} from '../src/mission-dag.js';
import {nodePrompt} from '../src/mission-dag-support.js';
import {validate} from '../src/schema.js';
import {buildTools} from '../src/tools.js';
import {discardMissionStagedProposals, readMissionStagedProposals} from '../src/acp-staged-proposal.js';
import {missionStatus} from '../src/mission-manager.js';

async function makeJob(t, plan) {
  const s = await stack(t);
  const nodes = validatePlan(plan);
  const hash = planHash(nodes);
  await s.memory.startMission('acp-project', 'acp-mission', {goal: 'test dispatch'});
  return {s, nodes, job: {id: 'acp-job', project_id: 'acp-project', mission_id: 'acp-mission', goal: 'test dispatch',
    nodes, plan_hash: hash, dag: initialDagState(nodes, null, hash), controller: new AbortController(), pauseRequested: false}};
}

const stopError = () => Object.assign(new Error('cancelled'), {code: 'cancelled'});
const sha = value => createHash('sha256').update(value).digest('hex');

for (const executor of ['acp', 'cli']) {
  for (const valid of [true, false]) test(`${executor} structured reviewer ${valid ? 'validates' : 'rejects'} output`, async t => {
    const schema = {type: 'object', properties: {ok: {type: 'boolean'}}, required: ['ok']};
    const {s, job} = await makeJob(t, {nodes: [{id: 'review', role: 'reviewer', prompt: 'Review', executor,
      ...(executor === 'cli' ? {cli_id: 'codex'} : {}), output_schema: schema}]});
    const execute = async ({task}) => {
      assert.match(task.prompt, /Return only JSON/);
      return {status: 'completed', content: valid ? '{"ok":true}' : '{"ok":"wrong"}'};
    };
    await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => assert.fail('unexpected delegate')},
      acpExecutor: execute, cliExecutor: execute, stopError});
    assert.equal(job.dag.review.status, valid ? 'done' : 'failed');
    if (valid) assert.deepEqual(job.dag.review.structured_output, {ok: true});
    else assert.equal(job.dag.review.error, 'response_invalid');
  });
}

test('MCP mission_start schema accepts an explicit CLI reviewer node and rejects malformed CLI identity', () => {
  const tool = buildTools().find(entry => entry.name === 'mission_start');
  assert.ok(tool);
  const base = {project_id: 'project', mission_id: 'mission', goal: 'review', plan: {nodes: [
    {id: 'review', prompt: 'Review supplied evidence', role: 'reviewer', executor: 'cli', cli_id: 'codex'},
  ]}};
  assert.equal(validate(tool.inputSchema, base).plan.nodes[0].cli_id, 'codex');
  assert.throws(() => validate(tool.inputSchema, {...base, plan: {nodes: [
    {id: 'review', prompt: 'Review supplied evidence', role: 'reviewer', executor: 'cli', cli_id: '--unsafe'},
  ]}}), {name: 'ValidationError'});
});

test('MCP mission_start contract represents CLI reviewer and worker roles with trusted injection and fail-closed semantics', () => {
  const tool = buildTools().find(entry => entry.name === 'mission_start');
  assert.ok(tool);
  const nodeSchema = tool.inputSchema.properties.plan.properties.nodes.items;
  const executorDescription = nodeSchema.properties.executor.description;
  const cliIdDescription = nodeSchema.properties.cli_id.description;
  assert.match(executorDescription, /reviewer and worker roles/);
  assert.match(executorDescription, /trusted executor injected/);
  assert.match(executorDescription, /fails closed and never falls back to inference/);
  assert.match(cliIdDescription, /Required only for executor cli/);
  assert.match(cliIdDescription, /worker or reviewer role/);
  for (const role of ['reviewer', 'worker']) {
    const plan = {nodes: [{id: `cli-${role}`, prompt: 'Task', role, executor: 'cli', cli_id: 'codex'}]};
    assert.equal(validate(tool.inputSchema, {project_id: 'project', mission_id: 'mission', goal: 'test', plan}).plan.nodes[0].role, role);
    const missingCliId = {nodes: [{id: `cli-${role}`, prompt: 'Task', role, executor: 'cli'}]};
    assert.equal(validate(tool.inputSchema, {project_id: 'project', mission_id: 'mission', goal: 'test', plan: missingCliId}).plan.nodes[0].executor, 'cli');
    assert.throws(() => validatePlan(missingCliId), {code: 'invalid_plan'});
  }
});

test('CLI review start is hidden without trusted injection and dispatches only to the injected CLI executor', async t => {
  let calls = 0;
  const s = await stack(t, {cliExecutor: async ({task}) => {
    calls++;
    assert.equal(task.role, 'reviewer');
    assert.equal(task.cli_id, 'codex');
    assert.equal(task.prompt, 'Review only this evidence');
    return {status: 'completed', provider: 'cli', model: 'codex', content: 'independent review'};
  }});
  await s.memory.initProject('project-cli-review', {workspace: s.root, repository: s.root});
  await s.memory.startMission('project-cli-review', 'mission-cli-review', {goal: 'Independent review'});
  assert.ok(await s.memory.getMission('project-cli-review', 'mission-cli-review'));
  assert.equal((await s.rpc('tools/list')).result.tools.some(tool => tool.name === 'cli_mission_review_start'), true);
  const started = await s.tool('cli_mission_review_start', {
    project_id: 'project-cli-review', mission_id: 'mission-cli-review', goal: 'Independent review',
    prompt: 'Review only this evidence', cli_id: 'codex', acceptance_criteria: ['Return evidence-based findings'],
  }, {scopes: new Set(['mission:control', 'memory:write', 'cli:execute']), projectIds: new Set(['project-cli-review'])});
  assert.equal(started.error, undefined, JSON.stringify(started));
  assert.ok(started.job_id, JSON.stringify(started));
  await waitFor(async () => calls === 1 && ['awaiting_acceptance', 'failed'].includes((await missionStatus(s.memory, {job_id: started.job_id})).status));
});

test('CLI review start is absent when no trusted CLI executor was injected', async t => {
  const s = await stack(t);
  assert.equal((await s.rpc('tools/list')).result.tools.some(tool => tool.name === 'cli_mission_review_start'), false);
});

test('CLI patch start persists a worker proposal and patch read returns only the scoped diff with digest', async t => {
  const s = await stack(t, {cliExecutor: async ({task}) => {
    assert.equal(task.role, 'worker');
    return {status: 'completed', content: 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1 @@\n-a\n+b\n'};
  }});
  await s.memory.initProject('project-cli-patch', {workspace: s.root, repository: s.root});
  await s.memory.startMission('project-cli-patch', 'mission-cli-patch', {goal: 'Patch'});
  const scopes = {scopes: new Set(['mission:control', 'memory:write', 'cli:execute']), projectIds: new Set(['project-cli-patch'])};
  const started = await s.tool('cli_mission_patch_start', {project_id: 'project-cli-patch', mission_id: 'mission-cli-patch', goal: 'Patch', prompt: 'Return diff', cli_id: 'codex'}, scopes);
  assert.equal(started.error, undefined, JSON.stringify(started));
  await waitFor(async () => (await s.memory.getMission('project-cli-patch', 'mission-cli-patch'))?.dag_state?.nodes?.['cli-patch']?.status === 'done');
  const read = await s.tool('cli_mission_patch_read', {project_id: 'project-cli-patch', mission_id: 'mission-cli-patch', task_id: 'cli-patch'},
    {scopes: new Set(['memory:read']), projectIds: new Set(['project-cli-patch'])});
  assert.equal(read.error, undefined, JSON.stringify(read));
  assert.equal(read.sha256, sha(read.content));
  assert.equal(read.author_cli_id, 'codex');
  assert.match(read.content, /diff --git/);
  const denied = await s.tool('cli_mission_patch_read', {project_id: 'project-cli-patch', mission_id: 'mission-cli-patch', task_id: 'cli-patch'},
    {scopes: new Set(['memory:read']), projectIds: new Set(['other-project'])});
  assert.ok(denied.error || denied.rpcError);
});

test('CLI worker output over the persistence bound fails instead of truncating a readable patch', async t => {
  const exact=await makeJob(t,{nodes:[{id:'cli-patch',prompt:'patch',role:'worker',executor:'cli',cli_id:'codex'}]});
  const prefix='diff --git a/a b/a\n';
  const exactContent=prefix+'x'.repeat(64_000-prefix.length);
  const exactResult=await runDag(exact.job,{memory:exact.s.memory,router:{cfg:{},delegate:async()=>assert.fail('CLI must not fall back')},
    cliExecutor:async()=>({status:'completed',content:exactContent}),stopError});
  assert.equal(exactResult.status,'nodes_completed');
  assert.equal(exact.job.dag['cli-patch'].output.length,64_000);
  const {s, job} = await makeJob(t, {nodes: [{id: 'cli-patch', prompt: 'patch', role: 'worker', executor: 'cli', cli_id: 'codex'}]});
  const result=await runDag(job,{memory:s.memory,router:{cfg:{},delegate:async()=>assert.fail('CLI must not fall back')},
    cliExecutor:async()=>({status:'completed',content:`diff --git a/a b/a\n${'x'.repeat(64_000)}`}),stopError});
  assert.equal(result.status,'failed');
  assert.equal(job.dag['cli-patch'].status,'failed');
  assert.equal(job.dag['cli-patch'].output,undefined);
});

test('direct MCP CLI patch start cannot bypass desktop consent for workspace evidence', async t => {
  let calls = 0;
  const s = await stack(t, {cliExecutor: async () => { calls++; return {status: 'completed', content: 'diff --git a/a b/a'}; }});
  await s.memory.initProject('project-cli-patch-evidence', {workspace: s.root, repository: s.root});
  await s.memory.startMission('project-cli-patch-evidence', 'mission-cli-patch-evidence', {goal: 'Patch'});
  const result = await s.tool('cli_mission_patch_start', {project_id: 'project-cli-patch-evidence', mission_id: 'mission-cli-patch-evidence', goal: 'Patch', prompt: 'Return diff', cli_id: 'codex', evidence_paths: ['src/a.js']},
    {scopes: new Set(['mission:control', 'memory:write', 'cli:execute']), projectIds: new Set(['project-cli-patch-evidence'])});
  assert.equal(result.error?.code, 'evidence_requires_desktop_consent');
  assert.equal(calls, 0);
});

test('direct MCP CLI review cannot bypass desktop consent to include workspace evidence', async t => {
  let calls = 0;
  const s = await stack(t, {cliExecutor: async () => { calls++; return {status: 'completed', content: 'review'}; }});
  await s.memory.initProject('project-cli-evidence', {workspace: s.root, repository: s.root});
  await s.memory.startMission('project-cli-evidence', 'mission-cli-evidence', {goal: 'Independent review'});
  const result = await s.tool('cli_mission_review_start', {
    project_id: 'project-cli-evidence', mission_id: 'mission-cli-evidence', goal: 'Review', prompt: 'Check', cli_id: 'codex', evidence_paths: ['src/index.js'],
  }, {scopes: new Set(['mission:control', 'memory:write', 'cli:execute']), projectIds: new Set(['project-cli-evidence'])});
  assert.equal(result.error?.code, 'evidence_requires_desktop_consent');
  assert.equal(calls, 0);
});

test('explicit ACP node invokes injected executor with task data only', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'acp-task', prompt: 'inspect safely', executor: 'acp'}]});
  let calls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => assert.fail('delegate must not run')},
    acpExecutor: async input => {
      calls++;
      assert.equal(input.task.id, 'acp-task');
      assert.match(input.task.prompt, /inspect safely/);
      assert.equal(Object.hasOwn(input.task, 'command'), false);
      assert.equal(Object.hasOwn(input.task, 'args'), false);
      assert.equal(Object.hasOwn(input.task, 'env'), false);
      return {status: 'completed', content: 'ACP result'};
    }, stopError});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(calls, 1);
  assert.equal(job.dag['acp-task'].output, 'ACP result');
});

test('explicit CLI reviewer invokes only its injected executor and records CLI identity', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'review', prompt: 'review safely', role: 'reviewer', executor: 'cli', cli_id: 'codex-review'}]});
  let calls = 0;
  let delegateCalls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegateCalls++; throw new Error('must not run'); }},
    cliExecutor: async ({task, job: executorJob, signal}) => {
      calls++;
      assert.equal(task.cli_id, 'codex-review');
      assert.equal(task.role, 'reviewer');
      assert.equal(signal, job.controller.signal);
      assert.equal(executorJob.nodes[0].executor, 'cli');
      return {status: 'completed', content: 'review result'};
    }, stopError});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(calls, 1);
  assert.equal(delegateCalls, 0);
  assert.equal(job.dag.review.provider, 'cli');
  assert.equal(job.dag.review.model, 'codex-review');
  assert.equal(job.dag.review.output, 'review result');
});

test('CLI reviewer prompt excludes executor conclusions and staged paths unless evidence is explicitly supplied', () => {
  const nodes = validatePlan({nodes: [
    {id: 'execute', title: 'Implement the fix', prompt: 'Change the code', role: 'worker', executor: 'acp'},
    {id: 'review', title: 'Audit the result', prompt: 'Review only the supplied patch text: PATCH_EVIDENCE_71a2',
      role: 'reviewer', executor: 'cli', cli_id: 'codex', depends_on: ['execute']},
  ]});
  const state = {
    execute: {output: 'EXECUTOR_CONCLUSION_MUST_NOT_REACH_REVIEWER', staged_changes: [
      {path: 'src/private-staged-path.ts', baseSha256: 'a'.repeat(64), stagedSha256: 'b'.repeat(64)},
    ]},
    review: {},
  };
  const prompt = nodePrompt('Fix and independently review a defect', nodes[1], nodes, state);
  assert.match(prompt, /PATCH_EVIDENCE_71a2/);
  assert.match(prompt, /dependency conclusions and rationales are omitted/i);
  assert.match(prompt, /raw CLI worker patch may be supplied below as untrusted evidence/i);
  assert.doesNotMatch(prompt, /EXECUTOR_CONCLUSION_MUST_NOT_REACH_REVIEWER/);
  assert.doesNotMatch(prompt, /src\/private-staged-path\.ts/);
  assert.doesNotMatch(prompt, /Review artifact index/);
});

test('malformed CLI plans are rejected before executor selection', () => {
  for (const node of [
    {id: 'cli', prompt: 'review', role: 'reviewer', executor: 'cli', cli_id: '  '},
    {id: 'cli', prompt: 'review', role: 'reviewer', executor: 'cli', cli_id: 'codex\nreview'},
    {id: 'cli', prompt: 'review', role: 'reviewer', executor: 'cli', cli_id: 'x'.repeat(129)},
    {id: 'cli', prompt: 'review', role: 'security', executor: 'cli', cli_id: 'codex'},
    {id: 'cli', prompt: 'review', role: 'reviewer', executor: 'delegate', cli_id: 'codex'},
    {id: 'cli', prompt: 'review', role: 'reviewer', executor: 'shell', cli_id: 'codex'},
  ]) assert.throws(() => validatePlan({nodes: [node]}), {code: 'invalid_plan'});
});

test('CLI reviewer fails closed when unavailable or when its executor throws', async t => {
  for (const cliExecutor of [undefined, async () => { throw new Error('CLI failed'); }]) {
    const {s, job} = await makeJob(t, {nodes: [{id: 'review', prompt: 'review', role: 'reviewer', executor: 'cli', cli_id: 'claude-review', max_attempts: 1}]});
    let delegateCalls = 0;
    const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegateCalls++; return {content: 'fallback'}; }}, cliExecutor, stopError});
    assert.equal(result.status, 'failed');
    assert.equal(job.dag.review.status, 'failed');
    assert.equal(delegateCalls, 0);
  }
});

test('ACP executor error fails the task without falling back to delegate', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'acp-task', prompt: 'inspect', executor: 'acp'}]});
  let delegated = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegated++; return {content: 'wrong path'}; }},
    acpExecutor: async () => { throw new Error('ACP launch failed'); }, stopError});
  assert.equal(result.status, 'failed');
  assert.equal(delegated, 0);
  assert.equal(job.dag['acp-task'].status, 'failed');
});

test('unknown ACP outcome is uncertain and never retried through delegate', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'acp-task', prompt: 'inspect', executor: 'acp', max_attempts: 3}]});
  let delegated = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegated++; return {content: 'wrong path'}; }},
    acpExecutor: async () => ({status: 'unknown'}), stopError});
  assert.equal(result.status, 'failed');
  assert.equal(result.failed_nodes[0].status, 'uncertain');
  assert.equal(job.dag['acp-task'].attempts, 1);
  assert.equal(delegated, 0);
});

test('default node keeps existing delegate behavior', async t => {
  const {s, job} = await makeJob(t, {nodes: [{id: 'regular', prompt: 'normal task'}]});
  let delegated = 0;
  let acpCalls = 0;
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => { delegated++; return {content: 'delegate result'}; }},
    acpExecutor: async () => { acpCalls++; return {status: 'completed', content: 'unexpected'}; }, stopError});
  assert.equal(result.status, 'nodes_completed');
  assert.equal(delegated, 1);
  assert.equal(acpCalls, 0);
  assert.equal(job.dag.regular.output, 'delegate result');
});

test('ACP auditor gets staged file evidence without executor response and proposals survive restart', async t => {
  const baseContent = 'const value = 1;\n';
  const content = 'const value = 2;\n';
  const change = {path: 'src/value.js', baseContent, content, baseSha256: sha(baseContent), stagedSha256: sha(content)};
  const {s, nodes, job} = await makeJob(t, {nodes: [
    {id: 'execute', role: 'worker', executor: 'acp', prompt: 'Implement the accepted change.'},
    {id: 'review', role: 'reviewer', executor: 'acp', prompt: 'Audit the staged change.', depends_on: ['execute']},
  ]});
  const received = [];
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => assert.fail('ACP plan must not use inference delegate')},
    acpExecutor: async ({task}) => {
      received.push(task);
      if (task.id === 'execute') return {status: 'completed', content: 'EXECUTOR_PRIVATE_RATIONALE', staged_changes: [change]};
      return {status: 'completed', content: 'reviewed staged proposal'};
    }, stopError});
  assert.equal(result.status, 'nodes_completed');
  const review = received.find(task => task.id === 'review');
  assert.ok(review);
  assert.equal(review.prompt.includes('EXECUTOR_PRIVATE_RATIONALE'), false);
  assert.match(review.prompt, /Review context boundary/);
  assert.match(review.prompt, /\/workspace\/\.parallax-review\/baseline\/src\/value\.js/);
  assert.match(review.prompt, /\/workspace\/\.parallax-review\/staged\/src\/value\.js/);
  assert.equal(review.prompt.includes(baseContent), false);
  assert.equal(review.prompt.includes(content), false);
  assert.deepEqual(review.review_changes, [change]);
  assert.deepEqual(job.dag.execute.staged_changes, [change]);

  const stored = await s.memory.getMission('acp-project', 'acp-mission');
  assert.deepEqual(stored.task_state.tasks.execute.staged_changes, [change]);
  assert.deepEqual((await readMissionStagedProposals(s.memory, 'acp-project', 'acp-mission')).proposals[0].changes, [change]);
  const resumed = initialDagState(nodes, stored.task_state, job.plan_hash);
  assert.deepEqual(resumed.execute.staged_changes, [change]);
});

test('ACP auditor fails closed when different dependencies propose the same path', async t => {
  const baseContent = 'before\n';
  const content = 'after\n';
  const change = {path: 'src/shared.js', baseContent, content, baseSha256: sha(baseContent), stagedSha256: sha(content)};
  const {s, job} = await makeJob(t, {nodes: [
    {id: 'execute-a', role: 'worker', executor: 'acp', prompt: 'Prepare proposal A.'},
    {id: 'execute-b', role: 'worker', executor: 'acp', prompt: 'Prepare proposal B.'},
    {id: 'review', role: 'reviewer', executor: 'acp', prompt: 'Audit proposals.', depends_on: ['execute-a', 'execute-b']},
  ]});
  const calls = [];
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async () => assert.fail('ACP plan must not use inference delegate')},
    acpExecutor: async ({task}) => {
      calls.push(task.id);
      return {status: 'completed', content: 'completed', ...(task.role === 'reviewer' ? {} : {staged_changes: [change]})};
    }, stopError});
  assert.equal(result.status, 'failed');
  assert.equal(job.dag.review.status, 'failed');
  assert.equal(job.dag.review.error, 'review_artifact_conflict');
  assert.equal(calls.includes('review'), false);
});

test('staged proposal discard requires terminal tasks, exact digest and a trusted actor', async t => {
  const baseContent='before\n',content='after\n';
  const change={path:'src/value.js',baseContent,content,baseSha256:sha(baseContent),stagedSha256:sha(content)};
  const {s,job}=await makeJob(t,{nodes:[{id:'execute',executor:'acp',prompt:'Prepare a bounded proposal.'}]});
  await runDag(job,{memory:s.memory,router:{cfg:{},delegate:async()=>assert.fail('ACP must not use inference')},
    acpExecutor:async()=>({status:'completed',content:'proposal ready',staged_changes:[change]}),stopError});
  const staged=await readMissionStagedProposals(s.memory,'acp-project','acp-mission');
  await assert.rejects(()=>discardMissionStagedProposals(s.memory,{projectId:'acp-project',missionId:'acp-mission',expectedDigest:staged.proposal_digest,actor:'trusted-test'}),
    error=>error.code==='mission_not_terminal');
  await assert.rejects(()=>discardMissionStagedProposals(s.memory,{projectId:'acp-project',missionId:'acp-mission',expectedDigest:'0'.repeat(64),actor:'trusted-test'}),
    error=>error.code==='mission_not_terminal');
  await s.memory.mutateMission('acp-project','acp-mission',current=>({...current,loop_state:{...current.loop_state,status:'completed'}}));
  await assert.rejects(()=>discardMissionStagedProposals(s.memory,{projectId:'acp-project',missionId:'acp-mission',expectedDigest:'0'.repeat(64),actor:'trusted-test'}),
    error=>error.code==='mission_proposal_changed');
  const receipt=await discardMissionStagedProposals(s.memory,{projectId:'acp-project',missionId:'acp-mission',expectedDigest:staged.proposal_digest,actor:'trusted-test'});
  assert.equal(receipt.discarded,true);
  assert.deepEqual((await readMissionStagedProposals(s.memory,'acp-project','acp-mission')).proposals,[]);
  const replay=await discardMissionStagedProposals(s.memory,{projectId:'acp-project',missionId:'acp-mission',expectedDigest:staged.proposal_digest,actor:'trusted-test'});
  assert.equal(replay.replayed,true);
});

test('inference auditor uses an isolated context and excludes exact executor provider:model keys', async t => {
  const {s, job} = await makeJob(t, {nodes: [
    {id: 'execute', role: 'worker', prompt: 'Do implementation work.'},
    {id: 'review', role: 'reviewer', prompt: 'Audit only.', depends_on: ['execute']},
  ]});
  const requests = [];
  const result = await runDag(job, {memory: s.memory, router: {cfg: {}, delegate: async request => {
    requests.push(request);
    return {content: request.role === 'worker' ? 'executor response and rationale' : 'audit result',
      provider: 'fixture', model: 'model-a'};
  }}, stopError});
  assert.equal(result.status, 'nodes_completed');
  const review = requests.find(request => request.role === 'reviewer');
  assert.equal(review.independent, true);
  assert.deepEqual(review.forbiddenTargets, ['fixture:model-a']);
  assert.equal(review.prompt.includes('executor response and rationale'), false);
});

