import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {SQLiteMemory} from '../src/sqlite-memory.js';
import {ProjectMemory} from '../src/memory.js';
import {atomicJson, readJson} from '../src/fsutil.js';
import {beginImportPolicy, markImportPolicyCommitted} from '../src/sqlite-import-policy-journal.js';

test('SQLite admission lock recovers policy journal on either side of commit', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-policy-recovery-'));
  const memory = new SQLiteMemory(path.join(base, 'memory.sqlite'));
  t.after(async () => { memory.close(); await fs.rm(base, {recursive:true,force:true}); });
  const previous = {schema:1, global_limit:4, project_limit:3};
  const next = {schema:1, global_limit:1, project_limit:1};
  const directory = path.join(memory.root, 'leases', 'mission-admission');
  const policy = path.join(directory, 'policy.json');
  await memory.withMissionAdmissionLock(() => atomicJson(policy, previous));
  await beginImportPolicy(memory, directory, next); // simulated crash before commit
  await memory.withMissionAdmissionLock(async () => {});
  assert.deepEqual(await readJson(policy, null), previous);
  const id = await beginImportPolicy(memory, directory, next);
  memory.transaction(() => markImportPolicyCommitted(memory.db, id)); // simulated crash after commit
  await memory.withMissionAdmissionLock(async () => {});
  assert.deepEqual(await readJson(policy, null), next);
  await assert.rejects(fs.access(path.join(directory, 'sqlite-import-policy.json')));
});

test('SQLite policy recovery survives an abruptly terminated process', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-policy-process-'));
  const database = path.join(base, 'memory.sqlite');
  t.after(() => fs.rm(base, {recursive:true,force:true}));
  const memoryModule = new URL('../src/sqlite-memory.js', import.meta.url).href;
  const journalModule = new URL('../src/sqlite-import-policy-journal.js', import.meta.url).href;
  const previous = {schema:1,global_limit:4,project_limit:3};
  const next = {schema:1,global_limit:1,project_limit:1};
  let memory = new SQLiteMemory(database);
  await memory.withMissionAdmissionLock(directory => atomicJson(path.join(directory, 'policy.json'), previous));
  memory.close();
  for (const committed of [false, true]) {
    const script = `import {SQLiteMemory} from ${JSON.stringify(memoryModule)};
      import {beginImportPolicy,markImportPolicyCommitted} from ${JSON.stringify(journalModule)};
      const m=new SQLiteMemory(process.argv[1]);
      await m.withMissionAdmissionLock(async d=>{
        const id=await beginImportPolicy(m,d,${JSON.stringify(next)});
        ${committed ? 'm.transaction(()=>markImportPolicyCommitted(m.db,id));' : ''}
        process.exit(17);
      });`;
    const child = spawnSync(process.execPath, ['--input-type=module','-e',script,database], {encoding:'utf8',timeout:30000});
    assert.equal(child.status, 17, child.stderr || String(child.error));
    // The process exited while holding the directory lock. Use the journal
    // recovery directly here; stale-lock reclamation has its own timeout tests.
    memory = new SQLiteMemory(database);
    const directory = path.join(memory.root, 'leases', 'mission-admission');
    const {recoverImportPolicy} = await import('../src/sqlite-import-policy-journal.js');
    await recoverImportPolicy(memory, directory);
    assert.deepEqual(await readJson(path.join(directory, 'policy.json'), null), committed ? next : previous);
    memory.close();
    // This isolated test owns the dead child's lock and removes only that lock.
    await fs.rm(path.join(directory, '.lock'), {recursive:true,force:true});
  }
});

test('failed destination transaction preserves admission policy and allows later writes', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-import-failure-'));
  const source = new ProjectMemory(path.join(base, 'source'));
  await fs.mkdir(path.join(base, 'destination'));
  const destination = new SQLiteMemory(path.join(base, 'destination', 'memory.sqlite'));
  t.after(async () => { destination.close(); await fs.rm(base, {recursive:true,force:true}); });
  await source.initProject('portable');
  await source.startMission('portable', 'mission', {goal:'import failure'});
  await source.withMissionAdmissionLock(d => atomicJson(path.join(d, 'policy.json'), {schema:1,global_limit:1,project_limit:1}));
  const snapshot = await source.exportSnapshot();
  const previous = {schema:1,global_limit:4,project_limit:3};
  await destination.withMissionAdmissionLock(d => atomicJson(path.join(d, 'policy.json'), previous));
  const transaction = destination.transaction.bind(destination);
  destination.transaction = fn => transaction(() => { fn(); throw Object.assign(new Error('simulated disk full'), {code:'SQLITE_FULL'}); });
  await assert.rejects(destination.importSnapshot(snapshot), /simulated disk full/);
  destination.transaction = transaction;
  assert.deepEqual(await destination.withMissionAdmissionLock(d => readJson(path.join(d, 'policy.json'), null)), previous);
  assert.equal(destination.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count, 0);
  await destination.initProject('after-failure');
  assert.ok(await destination.getProject('after-failure'));
});

test('semantic validation failure rolls back imported rows and policy', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-import-validation-'));
  await fs.mkdir(path.join(base, 'destination'));
  const source = new ProjectMemory(path.join(base, 'source'));
  const destination = new SQLiteMemory(path.join(base, 'destination', 'memory.sqlite'));
  t.after(async () => { destination.close(); await fs.rm(base, {recursive:true,force:true}); });
  await source.initProject('portable');
  await source.startMission('portable', 'mission', {goal:'validation'});
  await source.withMissionAdmissionLock(d => atomicJson(path.join(d, 'policy.json'), {schema:1,global_limit:1,project_limit:1}));
  const snapshot = await source.exportSnapshot();
  const previous = {schema:1,global_limit:4,project_limit:3};
  await destination.withMissionAdmissionLock(d => atomicJson(path.join(d, 'policy.json'), previous));
  destination.inspectIntegrity = () => ({issues:[{kind:'injected_failure'}]});
  await assert.rejects(destination.importSnapshot(snapshot), /destination semantic inspection/);
  assert.equal(destination.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count, 0);
  assert.deepEqual(await destination.withMissionAdmissionLock(d => readJson(path.join(d, 'policy.json'), null)), previous);
  await destination.initProject('after-validation-failure');
});

test('SQLite exports a portable snapshot that filesystem memory imports without losing receipts or recovery metadata', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-sqlite-snapshot-'));
  const source = new SQLiteMemory(path.join(base, 'source.sqlite'));
  t.after(async () => { source.close(); await fs.rm(base, {recursive: true, force: true}); });
  await source.initProject('portable');
  await source.startMission('portable', 'mission-1', {goal: 'sqlite to filesystem'});
  await source.appendEvent('portable', 'mission-1', 'snapshot_test', {ok: true});
  await source.recordCheckpoint('portable', 'mission-1', {summary: 'preserved'});
  await source.recordUsage('portable', 'mission-1', {usage_id: 'usage-1', at: new Date().toISOString(), status: 'success', provider: 'test', model: 'test', input_tokens: 1, output_tokens: 2, total_tokens: 3, estimated_cost_usd: 0});
  await source.recordSystemUsage({usage_id: 'system-1', at: new Date().toISOString(), status: 'success', provider: 'test', model: 'system', input_tokens: 2, output_tokens: 1, total_tokens: 3, estimated_cost_usd: 0});
  const reservationDay = new Date().toISOString().slice(0, 10);
  const portableReservation = {id: 'portable-active-reservation', usage_id: 'portable-reservation-usage', day: reservationDay,
    scope: 'mission', project_id: 'portable', mission_id: 'mission-1', calls: 1, tokens: 2, cost: 0.01, status: 'reserved', created_at: new Date().toISOString()};
  await source.reserveBudgetReservation(portableReservation, {});
  await source.updateProviderStatus('test', () => ({status: 'healthy'}));
  const archive = {archive_id: '01234567-89ab-cdef-0123-456789abcdef', project_id: 'portable', mission_id: 'mission-1', created_at: new Date().toISOString(), reason: 'corrupt_mission_state', checkpoint_sequence: 1, original_data: '{broken state'};
  source.db.prepare('INSERT INTO recovery_archive(archive_id, project_id, mission_id, created_at, reason, checkpoint_sequence, original_data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(archive.archive_id, archive.project_id, archive.mission_id, archive.created_at, archive.reason, archive.checkpoint_sequence, archive.original_data);

  const admissionPolicy = {schema: 1, global_limit: 4, project_limit: 3};
  await source.withMissionAdmissionLock(directory => atomicJson(path.join(directory, 'policy.json'), admissionPolicy));
  const snapshot = await source.exportSnapshot();
  assert.equal(snapshot.source.adapter, 'sqlite-wal-prototype');
  assert.deepEqual(JSON.parse(snapshot.payload.entries.find(entry => entry.path === 'mission-admission/policy.json').content), admissionPolicy);
  const destination = new ProjectMemory(path.join(base, 'restored'));
  await destination.importSnapshot(snapshot);
  assert.deepEqual(await destination.withMissionAdmissionLock(directory => readJson(path.join(directory, 'policy.json'), null)), admissionPolicy);
  await destination.reserveBudgetReservation(portableReservation, {});
  assert.equal((await destination.getMission('portable', 'mission-1')).goal, 'sqlite to filesystem');
  assert.equal((await destination.readJournal('portable', 'mission-1')).events[0].type, 'snapshot_test');
  assert.equal((await destination.usageRecords('portable', 'mission-1')).length, 1);
  assert.equal((await destination.getDailyUsage(new Date().toISOString().slice(0, 10))).calls, 2);
  assert.equal(JSON.parse(await fs.readFile(path.join(destination.usageDir(), 'budget-reservations.json'), 'utf8')).reservations['portable-active-reservation'].id, 'portable-active-reservation');
  const importedArchive = JSON.parse(await fs.readFile(path.join(destination.missionDir('portable', 'mission-1'), 'recovery-archives', `${archive.archive_id}.json`), 'utf8'));
  assert.deepEqual(importedArchive, archive);
});

test('filesystem exports a portable snapshot that SQLite imports atomically into an empty database', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-filesystem-to-sqlite-'));
  const source = new ProjectMemory(path.join(base, 'source'));
  const databasePath = path.join(base, 'restored.sqlite');
  let restored;
  t.after(async () => { try { restored?.close(); } catch {} await fs.rm(base, {recursive: true, force: true}); });
  await source.initProject('portable');
  await source.startMission('portable', 'mission-2', {goal: 'filesystem to SQLite'});
  await source.appendEvent('portable', 'mission-2', 'portable_event', {seq: 7});
  await source.recordCheckpoint('portable', 'mission-2', {summary: 'preserved'});
  await source.mutateMission('portable', 'mission-2', current => ({...current, sequence: 999_999}));
  assert.equal((await source.checkpoint('portable', 'mission-2', {summary: 'large sequence'})).sequence, 1_000_000);
  await fs.access(path.join(source.checkpointDir('portable', 'mission-2'), '1000000.json'));
  await source.recordUsage('portable', 'mission-2', {usage_id: 'portable-usage', at: new Date().toISOString(), status: 'success', provider: 'test', model: 'test', input_tokens: 4, output_tokens: 5, total_tokens: 9, estimated_cost_usd: 0});
  const reservationDay = new Date().toISOString().slice(0, 10);
  await source.reserveBudgetReservation({id: 'sqlite-import-reservation', usage_id: 'sqlite-import-usage', day: reservationDay,
    scope: 'mission', project_id: 'portable', mission_id: 'mission-2', calls: 1, tokens: 9, cost: 0.01, status: 'reserved', created_at: new Date().toISOString()}, {});
  await source.updateProviderStatus('test', () => ({status: 'healthy'}));

  const admissionPolicy = {schema: 1, global_limit: 5, project_limit: 2};
  await source.withMissionAdmissionLock(directory => atomicJson(path.join(directory, 'policy.json'), admissionPolicy));
  const snapshot = await source.exportSnapshot();
  assert.deepEqual(JSON.parse(snapshot.payload.entries.find(entry => entry.path === 'mission-admission/policy.json').content), admissionPolicy);
  restored = new SQLiteMemory(databasePath);
  const result = await restored.importSnapshot(snapshot);
  assert.equal(result.imported, true);
  assert.deepEqual(await restored.withMissionAdmissionLock(directory => readJson(path.join(directory, 'policy.json'), null)), admissionPolicy);
  assert.equal((await restored.getMission('portable', 'mission-2')).goal, 'filesystem to SQLite');
  assert.equal((await restored.readJournal('portable', 'mission-2')).events[0].seq, 1);
  assert.equal(restored.db.prepare('SELECT COUNT(*) AS count FROM checkpoints WHERE project_id = ? AND mission_id = ? AND sequence = ?').get('portable', 'mission-2', 1_000_000).count, 1);
  assert.equal((await restored.usageRecords('portable', 'mission-2')).length, 1);
  assert.equal((await restored.getDailyUsage(new Date().toISOString().slice(0, 10))).calls, 1);
  assert.equal(restored.db.prepare('SELECT COUNT(*) AS count FROM budget_reservations WHERE reservation_id = ?').get('sqlite-import-reservation').count, 1);
  assert.equal((await restored.getProviderStatus()).providers.test.status, 'healthy');
  await assert.rejects(restored.importSnapshot(snapshot), /empty destination store/);
  const policyPath = directory => path.join(directory, 'policy.json');
  const existingPolicy = {schema: 1, global_limit: 4, project_limit: 3};
  await restored.withMissionAdmissionLock(directory => atomicJson(policyPath(directory), existingPolicy));
  await assert.rejects(restored.importSnapshot(snapshot), /empty destination store/);
  assert.deepEqual(await restored.withMissionAdmissionLock(directory => readJson(policyPath(directory), null)), existingPolicy);
  await restored.initProject('after-rejected-import');
  assert.equal((await restored.getMission('portable', 'mission-2')).goal, 'filesystem to SQLite');
});
