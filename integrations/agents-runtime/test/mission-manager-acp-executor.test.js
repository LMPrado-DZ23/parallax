import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {missionCancel, missionShutdown, missionStart, missionStatus, startMissionQueueWorker} from '../src/mission-manager.js';
import {createAcpDagExecutor} from '../src/acp-mission-executor.js';
import {initialDagState, validatePlan} from '../src/mission-dag.js';
import {ToolError} from '../src/errors.js';
import {stack, waitFor} from './helpers-410.js';

const plan = executor => ({nodes: [{id: 'task-1', title: 'Bounded task', role: 'qa', prompt: 'Inspect this task',
  ...(executor ? {executor, acp_policy: 'STAGED_EXECUTION'} : {})}]});

test('missionStart passes its optional ACP executor through dispatch and completes the ACP node', async t => {
  const s = await stack(t, {cfg: {missionDeadlineMs: 600_000, delegateDeadlineMs: 300_000}});
  let acpCalls = 0;
  let delegateCalls = 0;
  let acpJobNodes;
  const session = new EventEmitter();
  session.agentCapabilities = {};
  const acpAgent = {
    session,
    async initialize() {},
    async newSession() {},
    async prompt() {
      acpCalls++;
      session.emit('update', {sessionUpdate: 'agent_message_chunk', content: {type: 'text', text: 'ACP result'}});
      return {stopReason: 'end_turn'};
    },
    async close() { return {sessionCancellationConfirmed: null, processTreeTerminationConfirmed: true}; }
  };
  const runtime = {id: 'fixture-acp', version: '1.0.0', executableSha256: 'a'.repeat(64), command: process.execPath,
    args: [], env: {}, isolation: {filesystem: 'read_only', network: 'restricted'}};
  const runAcp = createAcpDagExecutor({cfg: {}, budgetMs: 300_000, deadlineMs: 300_000, runtimeId: 'fixture-acp', resolveWorkspace: () => process.cwd(),
    resolveRuntime: async () => runtime, verifyRuntime: async value => ({...value, verified: true}),
    createReader: async () => async () => 'fixture workspace contents',
    createStagedFilesystem: async () => ({readTextFile: async () => 'fixture workspace contents', writeTextFile: async () => true,
      listChanges: () => [], discard() {}}),
    startIsolatedProcess: async () => acpAgent});
  let acpError;
  const acpExecutor = async input => {
    try { return await runAcp(input); }
    catch (error) { acpError = error; throw error; }
  };
  const captureAcpExecutor = async input => { acpJobNodes = input.job.nodes; return acpExecutor(input); };
  const router = {...s.router, delegate: async () => { delegateCalls++; return {content: 'delegate path'}; }};
  const started = await missionStart({router, memory: s.memory, acpExecutor:captureAcpExecutor},
    {project_id: 'manager-acp', mission_id: 'injected', goal: 'Run ACP task', plan: plan('acp')});

  await waitFor(async () => ['awaiting_acceptance', 'completed', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status), {attempts:6000,delay:50});
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'awaiting_acceptance', JSON.stringify({reason: status.reason, failed: status.failed_nodes, dag: status.dag, error: acpError?.stack}));
  assert.deepEqual(status.dag, {nodes: 1, done: 1, running: 0, pending: 0, failed: 0, skipped: 0});
  assert.equal(acpCalls, 1);
  assert.equal(delegateCalls, 0);
  assert.deepEqual(acpJobNodes.map(node => ({id:node.id,executor:node.executor,role:node.role})),
    [{id:'task-1',executor:'acp',role:'qa'}], 'trusted composition receives the normalized, complete DAG');
});

test('persists bounded ACP fallback evidence separately from the logical DAG attempt', async t => {
  const s=await stack(t);
  const acpExecutor=async ({task})=>({status:'completed',content:'fallback result',
    route_escalation:{primary_profile_id:'primary-v1',primary_failure_code:'acp_runtime_unverified',prior_effect_outcome:'failed_before_effect',
      fallback_profile_id:'fallback-v1',fallback_attempt_id:`${task.attempt_id}:fallback`,route_decision_sha256:'f'.repeat(64)}});
  acpExecutor.validateRouteEscalation=({task,routeEscalation})=>routeEscalation.primary_profile_id==='primary-v1'
    && routeEscalation.fallback_profile_id==='fallback-v1' && routeEscalation.route_decision_sha256==='f'.repeat(64)
    && routeEscalation.fallback_attempt_id===`${task.attempt_id}:fallback`;
  const started=await missionStart({router:s.router,memory:s.memory,acpExecutor},
    {project_id:'manager-acp',mission_id:'persist-fallback-evidence',goal:'Run ACP task',plan:plan('acp')});
  await waitFor(async()=>['awaiting_acceptance','completed','failed','failed_safe','cancelled','deadline_exceeded'].includes((await missionStatus(s.memory,{job_id:started.job_id})).status),{attempts:6000,delay:50});
  const saved=await s.memory.getMission('manager-acp','persist-fallback-evidence');
  const task=saved.task_state.tasks['task-1'];
  assert.equal(task.attempts,1,'the DAG counts one logical task attempt');
  assert.equal(task.acp_route_attempt_count,2,'the trusted route evidence accounts for both ACP profiles');
  assert.equal(task.acp_route_escalation.fallback_attempt_id,`${task.attempt_id}:fallback`);
});

test('persists ordered ACP route-attempt transitions in the fenced task checkpoint', async t => {
  const s=await stack(t,{cfg:{missionDeadlineMs:600_000,delegateDeadlineMs:300_000}});
  const acpExecutor=async ({task})=>{
    const routeHash='f'.repeat(64);
    const primary=task.attempt_id, fallback=`${primary}:fallback`;
    const record=(stage,state,attempt_id,profile_id,effect_outcome,failure_code)=>task.recordRouteAttempt({schema:1,stage,state,
      attempt_id,profile_id,effect_outcome,route_decision_sha256:routeHash,...(failure_code?{failure_code}:{})});
    await record('primary','prepared',primary,'primary-v1','none');
    await record('primary','failed_before_effect',primary,'primary-v1','failed_before_effect','acp_runtime_unverified');
    await record('fallback','prepared',fallback,'fallback-v1','none');
    await record('fallback','result_received',fallback,'fallback-v1','result_received');
    return {status:'completed',content:'fallback result'};
  };
  const started=await missionStart({router:s.router,memory:s.memory,acpExecutor},
    {project_id:'manager-acp',mission_id:'persist-route-attempt-ledger',goal:'Run ACP task',plan:plan('acp')});
  await waitFor(async()=>['awaiting_acceptance','completed','failed','failed_safe','cancelled','deadline_exceeded'].includes((await missionStatus(s.memory,{job_id:started.job_id})).status),{attempts:6000,delay:50});
  const status=await missionStatus(s.memory,{job_id:started.job_id});
  const saved=await s.memory.getMission('manager-acp','persist-route-attempt-ledger');
  assert.equal(status.status,'awaiting_acceptance',JSON.stringify(status));
  assert.deepEqual(saved.task_state.tasks['task-1'].route_attempt_events.map(({stage,state,effect_outcome})=>[stage,state,effect_outcome]),[
    ['primary','prepared','none'],['primary','failed_before_effect','failed_before_effect'],
    ['fallback','prepared','none'],['fallback','result_received','result_received']]);
  const restored=initialDagState(validatePlan(plan('acp')),saved.task_state,saved.task_state.plan_hash);
  assert.deepEqual(restored['task-1'].route_attempt_events,saved.task_state.tasks['task-1'].route_attempt_events,
    'the ordered route history survives task-state recovery');
  const tampered=structuredClone(saved.task_state);
  tampered.tasks['task-1'].route_attempt_events[2].route_decision_sha256='0'.repeat(64);
  assert.throws(()=>initialDagState(validatePlan(plan('acp')),tampered,tampered.plan_hash),
    error=>error.code==='acp_route_evidence_invalid');
  const detached=structuredClone(saved.task_state);
  detached.tasks['task-1'].route_attempt_events.forEach(event=>{
    event.attempt_id=event.attempt_id.replace(saved.task_state.tasks['task-1'].attempt_id,'other-attempt');
  });
  assert.throws(()=>initialDagState(validatePlan(plan('acp')),detached,detached.plan_hash),
    error=>error.code==='acp_route_evidence_invalid','recovery rejects a route chain detached from its recorded task-attempt binding');
});

test('persists unknown ACP effect outcome without admitting fallback during recovery', async t => {
  const s=await stack(t,{cfg:{missionDeadlineMs:600_000,delegateDeadlineMs:300_000}});
  let dispatches=0;
  const acpExecutor=async ({task})=>{
    const event=(state,effect_outcome,failure_code)=>task.recordRouteAttempt({schema:1,stage:'primary',state,
      attempt_id:task.attempt_id,route_decision_sha256:'a'.repeat(64),profile_id:'primary-v1',effect_outcome,
      ...(failure_code?{failure_code}:{})});
    dispatches++;
    await event('prepared','none');
    await event('unknown','unknown','acp_timeout');
    throw new ToolError('provider_effect_unknown','uncertain fixture result');
  };
  const started=await missionStart({router:s.router,memory:s.memory,acpExecutor},
    {project_id:'manager-acp',mission_id:'persist-unknown-route-outcome',goal:'Run ACP task',plan:plan('acp')});
  await waitFor(async()=>['awaiting_acceptance','completed','failed','failed_safe','deadline_exceeded','cancelled'].includes((await missionStatus(s.memory,{job_id:started.job_id})).status),{attempts:12000,delay:50});
  const saved=await s.memory.getMission('manager-acp','persist-unknown-route-outcome');
  assert.equal(dispatches,1);
  assert.equal(saved.task_state.tasks['task-1'].state,'uncertain');
  assert.deepEqual(saved.task_state.tasks['task-1'].route_attempt_events.map(event=>[event.stage,event.state]),
    [['primary','prepared'],['primary','unknown']]);
  const restored=initialDagState(validatePlan(plan('acp')),saved.task_state,saved.task_state.plan_hash);
  assert.equal(restored['task-1'].status,'uncertain');
  assert.equal(restored['task-1'].route_attempt_events.at(-1).effect_outcome,'unknown');
});

test('failed result-received route checkpoint keeps only the last durable ledger prefix', async t => {
  const s=await stack(t);
  const mutateMission=s.memory.mutateMission.bind(s.memory);
  let failResultCheckpoint=true;
  s.memory.mutateMission=(projectId,missionId,mutate)=>mutateMission(projectId,missionId,current=>{
    const next=mutate(current);
    const routeEvents=next.task_state?.tasks?.['task-1']?.route_attempt_events ?? [];
    if (failResultCheckpoint && routeEvents.at(-1)?.state==='result_received') {
      failResultCheckpoint=false;
      throw new Error('simulated durable result checkpoint failure');
    }
    return next;
  });
  const acpExecutor=async ({task})=>{
    await task.recordRouteAttempt({schema:1,stage:'primary',state:'prepared',attempt_id:task.attempt_id,
      route_decision_sha256:'b'.repeat(64),profile_id:'primary-v1',effect_outcome:'none'});
    await task.recordRouteAttempt({schema:1,stage:'primary',state:'result_received',attempt_id:task.attempt_id,
      route_decision_sha256:'b'.repeat(64),profile_id:'primary-v1',effect_outcome:'result_received'});
    return {status:'completed',content:'result whose route evidence did not persist'};
  };
  const started=await missionStart({router:s.router,memory:s.memory,acpExecutor},
    {project_id:'manager-acp',mission_id:'failed-result-route-checkpoint',goal:'Run ACP task',plan:plan('acp')});
  await waitFor(async()=>['awaiting_acceptance','completed','failed'].includes((await missionStatus(s.memory,{job_id:started.job_id})).status));
  const saved=await s.memory.getMission('manager-acp','failed-result-route-checkpoint');
  const task=saved.task_state.tasks['task-1'];
  assert.equal(task.state,'uncertain');
  assert.equal(task.attempt_status,'outcome_unknown');
  assert.equal(task.error,'effect_outcome_unknown');
  assert.deepEqual(task.route_attempt_events.map(event=>event.state),['prepared'],
    'a result event whose checkpoint failed is not copied into the later uncertain checkpoint');
  assert.equal(task.route_attempt_binding_id,task.attempt_id);
});

test('rejects ACP fallback evidence that does not match the authorized route binding', async t => {
  const s=await stack(t);
  const acpExecutor=async ({task})=>({status:'completed',content:'fallback result',
    route_escalation:{primary_profile_id:'attacker-profile',primary_failure_code:'acp_runtime_unverified',prior_effect_outcome:'failed_before_effect',
      fallback_profile_id:'fallback-v1',fallback_attempt_id:`${task.attempt_id}:fallback`,route_decision_sha256:'f'.repeat(64)}});
  acpExecutor.validateRouteEscalation=()=>false;
  const started=await missionStart({router:s.router,memory:s.memory,acpExecutor},
    {project_id:'manager-acp',mission_id:'reject-forged-fallback-evidence',goal:'Run ACP task',plan:plan('acp')});
  await waitFor(async()=>['awaiting_acceptance','completed','failed'].includes((await missionStatus(s.memory,{job_id:started.job_id})).status));
  const status=await missionStatus(s.memory,{job_id:started.job_id});
  assert.equal(status.status,'failed');
  assert.equal(status.dag.failed,1);
  const saved=await s.memory.getMission('manager-acp','reject-forged-fallback-evidence');
  assert.equal(saved.task_state.tasks['task-1'].acp_route_escalation,undefined);
});

test('missionStart fails an ACP node closed without injection and never calls router.delegate', async t => {
  const s = await stack(t);
  let delegateCalls = 0;
  const router = {...s.router, delegate: async () => { delegateCalls++; return {content: 'must not run'}; }};
  const started = await missionStart({router, memory: s.memory},
    {project_id: 'manager-acp', mission_id: 'missing-injection', goal: 'Run ACP task', plan: plan('acp')});

  await waitFor(async () => ['failed', 'completed', 'awaiting_acceptance'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'failed');
  assert.equal(status.reason, 'dag_nodes_failed');
  assert.equal(status.dag.failed, 1);
  assert.equal(delegateCalls, 0);
});

test('missionStart keeps the normal node on router.delegate when an ACP executor is also available', async t => {
  const s = await stack(t);
  let acpCalls = 0;
  let delegateCalls = 0;
  const router = {...s.router, delegate: async () => { delegateCalls++; return {content: 'delegate result'}; }};
  const started = await missionStart({router, memory: s.memory, acpExecutor: async () => {
    acpCalls++;
    return {status: 'completed', content: 'unexpected'};
  }}, {project_id: 'manager-acp', mission_id: 'default-router', goal: 'Run normal task', plan: plan()});

  await waitFor(async () => ['awaiting_acceptance', 'completed', 'failed'].includes(
    (await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'awaiting_acceptance');
  assert.equal(status.dag.done, 1);
  assert.equal(delegateCalls, 1);
  assert.equal(acpCalls, 0);
});

test('missionStart passes CLI reviewer execution through the DAG lifecycle', async t => {
  const s = await stack(t);
  let cliCalls = 0;
  let delegateCalls = 0;
  const started = await missionStart({router: {...s.router, delegate: async () => { delegateCalls++; return {content: 'inference fallback'}; }},
    memory: s.memory, cliExecutor: async ({task}) => {
      cliCalls++;
      assert.equal(task.cli_id, 'claude-review');
      return {status: 'completed', content: 'CLI review completed'};
    }}, {project_id: 'manager-cli', mission_id: 'cli-review', goal: 'Review changes',
    plan: {nodes: [{id: 'review', role: 'reviewer', executor: 'cli', cli_id: 'claude-review', prompt: 'Review changes', max_attempts: 1}]}});

  await waitFor(async () => ['awaiting_acceptance', 'completed', 'failed'].includes((await missionStatus(s.memory, {job_id: started.job_id})).status));
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'awaiting_acceptance');
  assert.equal(cliCalls, 1);
  assert.equal(delegateCalls, 0);
  const saved = await s.memory.getMission('manager-cli', 'cli-review');
  assert.equal(saved.task_state.tasks.review.provider, 'cli');
  assert.equal(saved.task_state.tasks.review.model, 'claude-review');
  assert.equal(saved.task_state.tasks.review.state, 'succeeded');
});

test('mission cancellation waits for ACP cleanup and exposes unconfirmed cleanup before terminal state', async t => {
  const s = await stack(t);
  let signalExecutorStarted;
  let signalAbortObserved;
  let finishCleanup;
  const executorStarted = new Promise(resolve => { signalExecutorStarted = resolve; });
  const abortObserved = new Promise(resolve => { signalAbortObserved = resolve; });
  const cleanupGate = new Promise(resolve => { finishCleanup = resolve; });
  const started = await missionStart({router: s.router, memory: s.memory, acpExecutor: async ({signal}) => {
    signalExecutorStarted();
    await new Promise(resolve => {
      if (signal.aborted) return resolve();
      signal.addEventListener('abort', resolve, {once: true});
    });
    signalAbortObserved();
    await cleanupGate;
    throw Object.assign(new Error('cleanup not confirmed'), {code: 'acp_cleanup_unconfirmed'});
  }}, {project_id: 'manager-acp', mission_id: 'cancel-cleanup', goal: 'Run ACP task', plan: plan('acp')});

  await executorStarted;
  const cancelling = await missionCancel(s.memory, started.job_id);
  assert.equal(cancelling.status, 'cancelling');
  await abortObserved;
  await new Promise(resolve => setTimeout(resolve, 50));
  const beforeCleanup = await s.memory.getMission('manager-acp', 'cancel-cleanup');
  assert.equal(beforeCleanup.loop_state.status, 'running', 'the mission must not become terminal while ACP cleanup is pending');

  finishCleanup();
  await waitFor(async () => (await missionStatus(s.memory, {job_id: started.job_id})).status === 'cancelled');
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'cancelled');
  assert.deepEqual(status.failed_nodes, [{id: 'task-1', status: 'uncertain', error: 'acp_cleanup_unconfirmed'}]);
  const afterCleanup = await s.memory.getMission('manager-acp', 'cancel-cleanup');
  assert.deepEqual(afterCleanup.loop_state.failed_nodes, status.failed_nodes);
  assert.equal(afterCleanup.task_state.tasks['task-1'].error, 'acp_cleanup_unconfirmed');
});

test('runtime shutdown aborts an active mission and waits for its execution cleanup', async t => {
  const s = await stack(t);
  let executorStarted;
  let observedAbort;
  const startedGate = new Promise(resolve => { executorStarted = resolve; });
  const abortedGate = new Promise(resolve => { observedAbort = resolve; });
  const started = await missionStart({router: s.router, memory: s.memory, acpExecutor: async ({signal}) => {
    executorStarted();
    await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}));
    observedAbort();
    throw signal.reason;
  }}, {project_id: 'manager-acp', mission_id: 'runtime-shutdown', goal: 'Shutdown cleanup', plan: plan('acp')});
  await startedGate;
  const result = await missionShutdown({graceMs: 10_000});
  await abortedGate;
  assert.deepEqual(result, {settled: true, pending: []});
  const status = await missionStatus(s.memory, {job_id: started.job_id});
  assert.equal(status.status, 'cancelled');
});

test('runtime shutdown reports unconfirmed executor cleanup instead of claiming completion', async t => {
  const s = await stack(t);
  let executorStarted;
  let allowCleanup;
  const startedGate = new Promise(resolve => { executorStarted = resolve; });
  const cleanupGate = new Promise(resolve => { allowCleanup = resolve; });
  const started = await missionStart({router: s.router, memory: s.memory, acpExecutor: async ({signal}) => {
    executorStarted();
    await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}));
    await cleanupGate;
    throw signal.reason;
  }}, {project_id: 'manager-acp', mission_id: 'runtime-shutdown-timeout', goal: 'Shutdown timeout', plan: plan('acp')});
  await startedGate;
  const result = await missionShutdown({graceMs: 1});
  assert.deepEqual(result, {settled: false, pending: [started.job_id]});
  allowCleanup();
  await waitFor(async () => (await missionStatus(s.memory, {job_id: started.job_id})).status === 'cancelled');
});

test('runtime shutdown reports terminal-state persistence failure as unconfirmed', async t => {
  // A failed write deliberately retains the job in the runtime registry.
  // Isolate this runtime so that later shutdown tests do not inherit that failure.
  const {missionStart: startIsolated, missionShutdown: shutdownIsolated} =
    await import('../src/mission-manager.js?test=terminal-persistence-failure');
  const s = await stack(t);
  let executorStarted;
  const startedGate = new Promise(resolve => { executorStarted = resolve; });
  const originalMutate = s.memory.mutateMission.bind(s.memory);
  s.memory.mutateMission = async (projectId, missionId, mutate, options) => originalMutate(projectId, missionId, current => {
    const next = mutate(current);
    if (next.job_state?.state === 'cancelled') throw new Error('synthetic terminal write failure');
    return next;
  }, options);
  const started = await startIsolated({router: s.router, memory: s.memory, acpExecutor: async ({signal}) => {
    executorStarted();
    await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}));
    throw signal.reason;
  }}, {project_id: 'manager-acp', mission_id: 'runtime-shutdown-persist-fail', goal: 'Persistence failure', plan: plan('acp')});
  await startedGate;
  const result = await shutdownIsolated({graceMs: 1_000});
  assert.deepEqual(result, {settled: false, pending: [started.job_id]});
  assert.deepEqual(await shutdownIsolated({graceMs: 1_000}), {settled: false, pending: [started.job_id]});
});

test('queue worker stop is bounded while a recovery scan is blocked', async t => {
  const s = await stack(t);
  let scanStarted;
  let finishScan;
  const startedGate = new Promise(resolve => { scanStarted = resolve; });
  const scanGate = new Promise(resolve => { finishScan = resolve; });
  s.memory.listProjects = async () => { scanStarted(); await scanGate; return []; };
  const worker = startMissionQueueWorker({router: s.router, memory: s.memory}, {intervalMs: 60_000});
  await startedGate;
  assert.deepEqual(await worker.stop(1), {settled: false});
  finishScan();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(await worker.stop(100), {settled: true});
});

test('shutdown closes mission admission and settles a mission already inside admission', async t => {
  const s = await stack(t);
  let admissionStarted;
  let finishAdmission;
  const startedGate = new Promise(resolve => { admissionStarted = resolve; });
  const admissionGate = new Promise(resolve => { finishAdmission = resolve; });
  const originalAdmissionLock = s.memory.withMissionAdmissionLock.bind(s.memory);
  s.memory.withMissionAdmissionLock = async callback => {
    admissionStarted();
    await admissionGate;
    return originalAdmissionLock(callback);
  };
  const starting = missionStart({router: s.router, memory: s.memory, acpExecutor: async () => {
    throw new Error('shutdown must prevent executor start');
  }}, {project_id: 'manager-acp', mission_id: 'runtime-shutdown-admission', goal: 'Admission race', plan: plan('acp')});
  await startedGate;
  // Admission and cancellation persist state to disk before shutdown settles.
  const stopping = missionShutdown({graceMs: 120_000, closeAdmission: true});
  finishAdmission();
  const started = await starting;
  assert.equal(started.status, 'cancelled');
  assert.deepEqual(await stopping, {settled: true, pending: []});
  const persisted = await s.memory.getMission('manager-acp', 'runtime-shutdown-admission');
  assert.equal(persisted.job_state.state, 'cancelled');
  await assert.rejects(missionStart({router: s.router, memory: s.memory}, {
    project_id: 'manager-acp', mission_id: 'runtime-shutdown-after-admission', goal: 'Reject new work',
  }), {code: 'runtime_shutting_down'});
});
