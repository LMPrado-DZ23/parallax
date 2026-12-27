import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAcpMissionExecutorFromEnvironment, createTrustedDockerAcpMissionExecutor} from '../src/acp-runtime-composition.js';

let fixtureDir;
let dockerClient;
let dockerHash;
before(async () => {
  fixtureDir = await mkdtemp(path.join(tmpdir(), 'parallax-acp-compose-'));
  dockerClient = path.join(fixtureDir, process.platform === 'win32' ? 'docker.exe' : 'docker');
  const bytes = Buffer.from('trusted docker client fixture');
  await writeFile(dockerClient, bytes, {flag:'wx'});
  dockerHash = createHash('sha256').update(bytes).digest('hex');
});
after(async () => { if (fixtureDir) await rm(fixtureDir, {recursive:true, force:true}); });

const profile = id => ({id, version: '1.0.0', executableSha256: 'a'.repeat(64), dockerSha256: dockerHash,
  command: dockerClient,
  args: ['--stdio'], env: {}, isolation: {filesystem: 'read_only', network: 'restricted'}, verified: true,
  image: `registry.invalid/${id}@sha256:${'c'.repeat(64)}`, executable: '/usr/local/bin/node', agentWorkspace: '/workspace',
  dockerEndpoint: process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'});

function fixture(overrides = {}) {
  const cfg = {workspaceRoots: [process.platform === 'win32' ? 'C:\\work\\project' : '/work/project']};
  const seen = [];
  const startAcpProcess = async options => {
    seen.push({type: 'launch', ...options});
    throw Object.assign(new Error('fixture launcher stops before CLI execution'), {code: 'fixture_stop'});
  };
  const executor = createTrustedDockerAcpMissionExecutor({cfg, projectId: `parallax-${'d'.repeat(32)}`,
    profiles: [profile('executor-v1'), profile('reviewer-v1')], taskProfiles: {execute: 'executor-v1', review: 'reviewer-v1'},
    verifyProfile: async candidate => candidate.verified === true,
    createReader: async ({workspace}) => { seen.push({type:'reader', workspace}); return async () => 'reviewed'; },
    createStagedFilesystem: async ({workspace}) => { seen.push({type:'stage', workspace}); return {readTextFile: async () => '', writeTextFile: async () => true, listChanges: () => [], discard: async () => true}; },
    startAcpProcess, resolveContext: async fixedProfile => ({name:'local-fixture', endpoint:fixedProfile.dockerEndpoint}), remove: async () => true, ...overrides});
  const managed = Object.assign(context => executor({...context, task:{claimDispatch:async()=>true,
    recordRouteAttempt:async()=>{}, ...context.task}}), {validateRouteEscalation:executor.validateRouteEscalation});
  return {executor:managed, seen, cfg};
}

test('binds ACP runtime selection and workspace to main-process project/task IDs', async () => {
  const {executor, seen, cfg} = fixture();
  const job = {id:'job-1', mission_id:'mission-1', project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:1}, {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  await assert.rejects(executor({task: {id:'review', role:'reviewer', prompt:'Review', acp_policy:'READ_ONLY_REVIEW', attempt:1, attempt_id:'attempt-1'},
    job, signal: new AbortController().signal}), {code:'provider_effect_unknown'});
  assert.deepEqual(seen.map(item => item.type), ['reader', 'launch']);
  assert.equal(seen[0].workspace, cfg.workspaceRoots[0]);
  assert.equal(seen[1].cwd, cfg.workspaceRoots[0]);
});

test('rejects ACP plans whose reviewer does not depend on every executor before process launch', async () => {
  const {executor, seen} = fixture({
    profiles:[profile('executor-a-v1'),profile('executor-b-v1'),profile('reviewer-v1')],
    taskProfiles:{'execute-a':'executor-a-v1','execute-b':'executor-b-v1',review:'reviewer-v1'},
  });
  const job = {id:'job-review-gap', mission_id:'mission-review-gap', project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[
      {id:'execute-a',executor:'acp',role:'worker',max_attempts:1,depends_on:[]},
      {id:'execute-b',executor:'acp',role:'worker',max_attempts:1,depends_on:[]},
      {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute-a']},
    ]};
  await assert.rejects(executor({
    task:{id:'execute-a',role:'worker',prompt:'Prepare staged changes',acp_policy:'STAGED_EXECUTION',attempt:1,attempt_id:'attempt-review-gap'},
    job, signal:new AbortController().signal,
  }), {code:'acp_reviewer_evidence_required'});
  assert.deepEqual(seen, [], 'invalid review plan is rejected before any ACP process or workspace is opened');
});

test('rejects unbound project, unknown task and renderer-controlled profile identifiers', async () => {
  const {executor, seen} = fixture();
  const task = {id:'execute', role:'worker', prompt:'Work', acp_policy:'STAGED_EXECUTION', attempt:1, attempt_id:'attempt-1'};
  const job = {id:'job-1', mission_id:'mission-1', project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:1}, {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  await assert.rejects(executor({task, job:{...job, project_id:'parallax-other'}, signal:new AbortController().signal}),
    error => error.code === 'acp_project_scope_denied');
  await assert.rejects(executor({task:{...task, id:'unmapped'}, job, signal:new AbortController().signal}),
    error => error.code === 'acp_runtime_unavailable');
  assert.equal(seen.length, 0);
  assert.throws(() => fixture({taskProfiles:{execute:'../../host', review:'reviewer-v1'}}), /opaque profile ID/);
});

test('native session resolver cannot bind a different project or an asynchronous scope', async () => {
  const projectId = `parallax-${'d'.repeat(32)}`;
  const job = {id:'job-1', mission_id:'mission-1', project_id:projectId,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:1}, {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  const task = {id:'execute',role:'worker',prompt:'Work',acp_policy:'STAGED_EXECUTION',attempt:1,attempt_id:'attempt-1'};
  for (const resolveNativeSession of [() => ({project:'other'}), async () => ({project:projectId})]) {
    const {executor, seen} = fixture({resolveNativeSession});
    await assert.rejects(executor({job, task, signal:new AbortController().signal}), {code:'acp_project_scope_denied'});
    assert.deepEqual(seen, []);
  }
});

test('trusted composition resolves host identity for actual task dispatch and rejects invalid bindings', async () => {
  const projectId = `parallax-${'d'.repeat(32)}`;
  const job = {id:'job-1', mission_id:'mission-1', project_id:projectId,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:1}, {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  const task = {id:'execute',role:'worker',prompt:'Work',acp_policy:'STAGED_EXECUTION',attempt:1,attempt_id:'attempt-1'};
  const seenBindings = [];
  const nativeSessionHost = {ttlMs:1000, getHostBinding: context => {
    seenBindings.push(context);
    return {project:'foreign-project', principal:'desktop-user', account:'local', host:'desktop', onContinuity:() => {}};
  }};
  const {executor, seen} = fixture({nativeSessionHost});
  await assert.rejects(executor({job, task, signal:new AbortController().signal}), {code:'acp_native_scope_invalid'});
  assert.equal(seenBindings.length, 1);
  assert.equal(seenBindings[0].job.project_id, projectId);
  assert.equal(seenBindings[0].task.id, 'execute');
  assert.equal(seen.length, 0);
  assert.throws(() => fixture({nativeSessionHost, resolveNativeSession:() => undefined}), /exactly one/);
  assert.throws(() => fixture({nativeSessionHost:{ttlMs:0, getHostBinding:() => null}}), /bounded lifetime/);
});

test('selects exactly the main-process-authorized fallback on attempt two', async () => {
  const secondExecutor = profile('executor-v2');
  const {executor, seen} = fixture({profiles:[profile('executor-v1'), secondExecutor, profile('reviewer-v1')],
    taskProfiles:{execute:['executor-v1','executor-v2'],review:'reviewer-v1'},routeDecisionSha256:'f'.repeat(64)});
  const job={id:'job-2',mission_id:'mission-2',project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:2},
      {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  await assert.rejects(executor({task:{id:'execute',role:'worker',prompt:'Work',acp_policy:'STAGED_EXECUTION',attempt:2,attempt_id:'attempt-2'},
    job,signal:new AbortController().signal}),{code:'provider_effect_unknown'});
  assert.ok(seen.at(-1).args.includes(secondExecutor.image));
});

test('validates persisted ACP fallback evidence against the exact authorized profile mapping and decision hash', () => {
  const routeHash='f'.repeat(64);
  const {executor}=fixture({profiles:[profile('executor-v1'),profile('executor-v2'),profile('reviewer-v1')],
    taskProfiles:{execute:['executor-v1','executor-v2'],review:'reviewer-v1'},routeDecisionSha256:routeHash});
  const job={id:'job-4',mission_id:'mission-4',project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:1},
      {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']} ]};
  const task={id:'execute',role:'worker',attempt:1,attempt_id:'attempt-bound'};
  const routeEscalation={primary_profile_id:'executor-v1',fallback_profile_id:'executor-v2',primary_failure_code:'acp_runtime_unverified',
    prior_effect_outcome:'failed_before_effect',fallback_attempt_id:'attempt-bound:fallback',route_decision_sha256:routeHash};
  assert.equal(executor.validateRouteEscalation({job,task,routeEscalation}),true);
  assert.equal(executor.validateRouteEscalation({job,task,routeEscalation:{...routeEscalation,primary_profile_id:'other-profile'}}),false);
  assert.equal(executor.validateRouteEscalation({job,task,routeEscalation:{...routeEscalation,route_decision_sha256:'a'.repeat(64)}}),false);
  assert.equal(executor.validateRouteEscalation({job,task:{...task,id:'unknown'},routeEscalation}),false);
});

test('requires a decision fingerprint for fallback mappings and rejects more than one fallback attempt', async () => {
  const profiles=[profile('executor-v1'),profile('executor-v2'),profile('reviewer-v1')];
  assert.throws(()=>fixture({profiles,taskProfiles:{execute:['executor-v1','executor-v2'],review:'reviewer-v1'}}),/fingerprint/);
  const executor=fixture({profiles,taskProfiles:{execute:['executor-v1','executor-v2'],review:'reviewer-v1'},routeDecisionSha256:'a'.repeat(64)}).executor;
  const job={id:'job-3',mission_id:'mission-3',project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:3},
      {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  await assert.rejects(executor({task:{id:'execute',role:'worker',attempt:1},job,signal:new AbortController().signal}),
    error=>error.code==='acp_plan_invalid');
});

test('requires two distinct registered runtime profiles and one canonical workspace', () => {
  assert.throws(() => fixture({taskProfiles:{execute:'executor-v1', review:'executor-v1'}}), /two distinct runtime profiles/);
  assert.throws(() => fixture({cfg:{workspaceRoots:[]}}), /one canonical workspace/);
  assert.throws(() => fixture({cfg:{workspaceRoots:['/work/project/../other']}}), /one canonical workspace/);
});

test('constructs only a complete bounded runtime composition from the explicit child environment', () => {
  assert.equal(createAcpMissionExecutorFromEnvironment({}, {workspaceRoots:['/work/project']}), undefined);
  assert.throws(() => createAcpMissionExecutorFromEnvironment({DZ23_ACP_PROJECT_ID:'x'}, {workspaceRoots:['/work/project']}), /incomplete/);
  const env = {DZ23_ACP_PROJECT_ID:`parallax-${'d'.repeat(32)}`,
    DZ23_ACP_PROFILE_CATALOG_JSON:JSON.stringify([profile('executor-v1'), profile('reviewer-v1')]),
    DZ23_ACP_TASK_PROFILES_JSON:JSON.stringify({execute:'executor-v1', review:'reviewer-v1'})};
  const cfg = {workspaceRoots:[process.platform === 'win32' ? 'C:\\work\\project' : '/work/project']};
  const executor = createAcpMissionExecutorFromEnvironment(env, cfg,
    {verifyProfile:async candidate => candidate.verified === true, startAcpProcess:async () => ({})});
  assert.equal(typeof executor, 'function');
  assert.throws(() => createAcpMissionExecutorFromEnvironment({...env, DZ23_ACP_TASK_PROFILES_JSON:'[]'},
    cfg, {verifyProfile:async () => true}), /per-task profile map/);
  assert.throws(() => createAcpMissionExecutorFromEnvironment({...env, DZ23_ACP_PROFILE_CATALOG_JSON:'x'.repeat(256 * 1024 + 1)},
    cfg, {verifyProfile:async () => true}), /size limit/);
});


test('rejects noncanonical decision fingerprints even for a single-candidate route', () => {
  for (const routeDecisionSha256 of [null, ['a'.repeat(64)], 123, {}, 'A'.repeat(64), '', 'a'.repeat(63)]) {
    assert.throws(() => fixture({routeDecisionSha256}), /fingerprint/);
    assert.throws(() => fixture({taskProfiles:{execute:['executor-v1','executor-v2'],review:'reviewer-v1'},
      profiles:[profile('executor-v1'),profile('executor-v2'),profile('reviewer-v1')],routeDecisionSha256}), /fingerprint/);
  }
  assert.equal(typeof fixture().executor,'function');
  assert.equal(typeof fixture({routeDecisionSha256:'a'.repeat(64)}).executor,'function');
});

test('rejects overlapping reviewer candidates and unbound task attempts before opening a workspace', async () => {
  const {executor,seen}=fixture({profiles:[profile('executor-v1'),profile('executor-v2'),profile('reviewer-v1')],
    taskProfiles:{execute:['executor-v1','executor-v2'],review:'executor-v2'},routeDecisionSha256:'a'.repeat(64)});
  const job={id:'job-1',mission_id:'mission-1',project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker',max_attempts:2},
      {id:'review',executor:'acp',role:'reviewer',max_attempts:1,depends_on:['execute']}]};
  await assert.rejects(executor({task:{id:'execute',attempt:1},job}),e=>e.code==='acp_reviewer_independence_required');
  const valid=fixture();
  await assert.rejects(valid.executor({task:{id:'execute',attempt:2},job:{...job,nodes:[
    {...job.nodes[0],max_attempts:1},job.nodes[1]]}}),e=>e.code==='acp_runtime_unavailable');
  assert.deepEqual(seen,[]);
  assert.deepEqual(valid.seen,[]);
});

test('rejects malformed ACP environment JSON and orphaned fingerprint', () => {
  const env={DZ23_ACP_PROJECT_ID:`parallax-${'d'.repeat(32)}`,
    DZ23_ACP_PROFILE_CATALOG_JSON:'{',DZ23_ACP_TASK_PROFILES_JSON:'{}'};
  assert.throws(()=>createAcpMissionExecutorFromEnvironment(env,{workspaceRoots:[fixtureDir]}),/valid JSON/);
  assert.throws(()=>createAcpMissionExecutorFromEnvironment({...env,DZ23_ACP_PROFILE_CATALOG_JSON:'[]',
    DZ23_ACP_ROUTE_DECISION_SHA256:['a'.repeat(64)]},{workspaceRoots:[fixtureDir]}),/fingerprint/);
});
