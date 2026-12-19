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
  return {executor, seen, cfg};
}

test('binds ACP runtime selection and workspace to main-process project/task IDs', async () => {
  const {executor, seen, cfg} = fixture();
  const job = {id:'job-1', mission_id:'mission-1', project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker'}, {id:'review',executor:'acp',role:'reviewer',depends_on:['execute']}]};
  await assert.rejects(executor({task: {id:'review', role:'reviewer', prompt:'Review', acp_policy:'READ_ONLY_REVIEW', attempt_id:'attempt-1'},
    job, signal: new AbortController().signal}), {code:'provider_effect_unknown'});
  assert.deepEqual(seen.map(item => item.type), ['reader', 'launch']);
  assert.equal(seen[0].workspace, cfg.workspaceRoots[0]);
  assert.equal(seen[1].cwd, cfg.workspaceRoots[0]);
});

test('rejects unbound project, unknown task and renderer-controlled profile identifiers', async () => {
  const {executor, seen} = fixture();
  const task = {id:'execute', role:'worker', prompt:'Work', acp_policy:'STAGED_EXECUTION', attempt_id:'attempt-1'};
  const job = {id:'job-1', mission_id:'mission-1', project_id:`parallax-${'d'.repeat(32)}`,
    nodes:[{id:'execute',executor:'acp',role:'worker'}, {id:'review',executor:'acp',role:'reviewer',depends_on:['execute']}]};
  await assert.rejects(executor({task, job:{...job, project_id:'parallax-other'}, signal:new AbortController().signal}),
    error => error.code === 'acp_project_scope_denied');
  await assert.rejects(executor({task:{...task, id:'unmapped'}, job, signal:new AbortController().signal}),
    error => error.code === 'acp_runtime_unavailable');
  assert.equal(seen.length, 0);
  assert.throws(() => fixture({taskProfiles:{execute:'../../host', review:'reviewer-v1'}}), /opaque profile ID/);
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
