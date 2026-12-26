import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {existsSync} from 'node:fs';
import {resolveNativeWorkspaceAddonPath} from '../src/native-workspace.js';
import {createAcpStagedFilesystem, createAcpStagedOverlay} from '../src/acp-staged-filesystem.js';
import {validateAcpStagedChanges, readMissionStagedProposals, discardMissionStagedProposals} from '../src/acp-staged-proposal.js';
import {createHash} from 'node:crypto';

const root = path.join(path.parse(process.cwd()).root, 'acp-staged-overlay-test');

function overlay(files, options = {}) {
  const original = new Map(Object.entries(files).map(([name, value]) => [path.normalize(name).replaceAll('\\', '/'), Buffer.from(value)]));
  const staged = createAcpStagedOverlay({workspaceRoot: root, maxFileBytes: 1024,
    readOriginal: async relative => {
      const value = original.get(relative.replaceAll('\\', '/'));
      if (!value) throw new Error('fixture file does not exist');
      return value;
    }, ...options});
  return {original, staged};
}

test('production staged filesystem fails closed without native backend', async () => {
  if (process.env.DZ23_WORKSPACE_BACKEND === 'native') return;
  const workspace = path.resolve(os.tmpdir());
  await assert.rejects(createAcpStagedFilesystem({cfg: {workspaceRoots: [workspace]}, workspace}),
    error => error.code === 'workspace_backend_unsupported');
});

test('production staged filesystem releases its pinned native workspace when discarded', async t => {
  const addon = resolveNativeWorkspaceAddonPath();
  if (process.env.DZ23_WORKSPACE_BACKEND !== 'native' || !addon || !existsSync(addon)) {
    t.skip('native workspace addon is not configured for this process');
    return;
  }
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-staged-native-'));
  const file = path.join(workspace, 'README.md');
  await fs.writeFile(file, 'baseline', 'utf8');
  let staged;
  t.after(async () => { staged?.discard(); await fs.rm(workspace, {recursive: true, force: true}); });
  staged = await createAcpStagedFilesystem({cfg: {workspaceRoots: [workspace], workspaceMaxFileBytes: 1024}, workspace});
  assert.equal(await staged.readTextFile({path: file}), 'baseline');
  staged.discard();
  await fs.rm(workspace, {recursive: true});
});

test('in-memory overlay reads, stages existing text files, hashes changes, and never mutates originals', async () => {
  const {original, staged} = overlay({'src/app.ts': 'const label = "old";\n'});
  const file = path.join(root, 'src', 'app.ts');
  assert.equal(await staged.readTextFile({path: file}), 'const label = "old";\n');
  assert.equal(await staged.writeTextFile({path: file, content: 'const label = "new";\n'}), true);
  assert.equal(await staged.readTextFile({path: file}), 'const label = "new";\n');
  assert.equal(original.get(path.join('src', 'app.ts').replaceAll('\\', '/')).toString('utf8'), 'const label = "old";\n');
  const changes = staged.listChanges();
  assert.equal(changes.length, 1);
  assert.deepEqual(Object.keys(changes[0]).sort(), ['baseContent', 'baseSha256', 'content', 'path', 'stagedSha256']);
  assert.equal(changes[0].baseContent, 'const label = "old";\n');
  assert.equal(changes[0].path, 'src/app.ts');
  assert.match(changes[0].baseSha256, /^[a-f0-9]{64}$/);
  assert.match(changes[0].stagedSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(changes[0].baseSha256, changes[0].stagedSha256);
  assert.equal(changes[0].content, 'const label = "new";\n');
  await staged.writeTextFile({path: file, content: 'const label = "old";\n'});
  assert.deepEqual(staged.listChanges(), [], 'restoring the baseline removes the staged change');
});

test('staged proposal preserves a bounded baseline and verifies its hash for human review', async () => {
  const {staged} = overlay({'src/app.ts': 'const label = "old";\n'});
  const file = path.join(root, 'src', 'app.ts');
  await staged.writeTextFile({path: file, content: 'const label = "new";\n'});
  const [proposal] = staged.listChanges();
  assert.deepEqual(validateAcpStagedChanges([proposal]), [proposal]);
  assert.throws(() => validateAcpStagedChanges([{...proposal, baseContent: 'tampered baseline'}]), /baseline exceeds limits or has a content hash mismatch/);
});

test('overlay enforces authorized existing paths, protected segments, and valid UTF-8', async () => {
  const {staged} = overlay({'src/app.ts': 'okay', 'env.txt': 'db content', 'bad.txt': Buffer.from([0xc3, 0x28])});
  await assert.rejects(staged.readTextFile({path: path.join(root, '..', 'outside.txt')}), error => error.code === 'workspace_denied');
  await assert.rejects(staged.writeTextFile({path: path.join(root, '.env'), content: 'no'}), error => error.code === 'workspace_denied');
  await assert.rejects(staged.readTextFile({path: path.join(root, 'missing.txt')}), error => error.code === 'workspace_denied');
  await assert.rejects(staged.readTextFile({path: path.join(root, 'bad.txt')}), error => error.code === 'workspace_denied');
});

test('overlay masks secrets on reads and refuses edits to secret-bearing files or new secret content', async () => {
  const {staged} = overlay({'.gitignore': 'safe', 'db.txt': 'postgres://alice:s3cr3t@db.internal/app'});
  const secretPath = path.join(root, 'db.txt');
  const visible = await staged.readTextFile({path: secretPath});
  assert.equal(visible.includes('s3cr3t'), false);
  await assert.rejects(staged.writeTextFile({path: secretPath, content: 'safe replacement'}), error => error.code === 'workspace_denied');
  await assert.rejects(staged.writeTextFile({path: path.join(root, '.gitignore'), content: 'postgres://alice:s3cr3t@db.internal/app'}),
    error => error.code === 'workspace_denied');
  assert.deepEqual(staged.listChanges(), []);
});

test('overlay enforces per-file, aggregate-byte and changed-file limits without partial changes', async () => {
  const files = {'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c'};
  const tooSmallFile = overlay(files, {maxFileBytes: 2});
  await assert.rejects(tooSmallFile.staged.writeTextFile({path: path.join(root, 'a.txt'), content: 'abc'}), error => error.code === 'workspace_denied');

  const byteBounded = overlay(files, {maxTotalBytes: 3});
  await byteBounded.staged.writeTextFile({path: path.join(root, 'a.txt'), content: 'aa'});
  await assert.rejects(byteBounded.staged.writeTextFile({path: path.join(root, 'b.txt'), content: 'bb'}), error => error.code === 'workspace_limit');
  assert.deepEqual(byteBounded.staged.listChanges().map(change => change.path), ['a.txt']);

  const fileBounded = overlay(files, {maxFiles: 1});
  await fileBounded.staged.writeTextFile({path: path.join(root, 'a.txt'), content: 'aa'});
  await assert.rejects(fileBounded.staged.writeTextFile({path: path.join(root, 'b.txt'), content: 'bb'}), error => error.code === 'workspace_limit');
  assert.deepEqual(fileBounded.staged.listChanges().map(change => change.path), ['a.txt']);
});

test('read-only scans do not consume the staging cache, and staged baselines are bounded', async () => {
  const {staged} = overlay({'a.txt': 'aa', 'b.txt': 'bb', 'c.txt': 'cc'}, {maxFiles: 2, maxTotalBytes: 3});
  for (const name of ['a.txt', 'b.txt', 'c.txt']) {
    assert.equal(await staged.readTextFile({path: path.join(root, name)}), name[0] + name[0]);
  }
  await staged.writeTextFile({path: path.join(root, 'a.txt'), content: 'a1'});
  await assert.rejects(staged.writeTextFile({path: path.join(root, 'b.txt'), content: 'b1'}), error => error.code === 'workspace_limit');
  assert.deepEqual(staged.listChanges().map(change => change.path), ['a.txt']);
});

test('overlay validates bounded one-based line requests', async () => {
  const {staged} = overlay({'src/app.ts': 'one\ntwo\nthree'});
  const file = path.join(root, 'src', 'app.ts');
  assert.equal(await staged.readTextFile({path: file, line: 2, limit: 1}), 'two');
  await assert.rejects(staged.readTextFile({path: file, line: 0}), error => error.code === 'workspace_denied');
  await assert.rejects(staged.readTextFile({path: file, line: 10_001}), error => error.code === 'workspace_denied');
});

test('discard closes in-flight reads and writes without returning or retaining content', async () => {
  let releaseRead;
  let markReadStarted;
  const readStarted = new Promise(resolve => { markReadStarted = resolve; });
  const pendingRead = new Promise(resolve => { releaseRead = resolve; });
  const staged = createAcpStagedOverlay({workspaceRoot: root, maxFileBytes: 1024,
    readOriginal: async () => { markReadStarted(); return pendingRead; }});
  const file = path.join(root, 'src', 'app.ts');
  const read = staged.readTextFile({path: file});
  await readStarted;
  staged.discard();
  releaseRead(Buffer.from('private content'));
  await assert.rejects(read, error => error.code === 'workspace_denied');

  let releaseWriteRead;
  let markWriteReadStarted;
  const writeReadStarted = new Promise(resolve => { markWriteReadStarted = resolve; });
  const pendingWriteRead = new Promise(resolve => { releaseWriteRead = resolve; });
  const stagedWrite = createAcpStagedOverlay({workspaceRoot: root, maxFileBytes: 1024,
    readOriginal: async () => { markWriteReadStarted(); return pendingWriteRead; }});
  const write = stagedWrite.writeTextFile({path: file, content: 'proposed change'});
  await writeReadStarted;
  stagedWrite.discard();
  releaseWriteRead(Buffer.from('original'));
  await assert.rejects(write, error => error.code === 'workspace_denied');
});

test('overlay honors cancellation and discard clears staged content and closes the overlay', async () => {
  const {staged} = overlay({'src/app.ts': 'base'});
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(staged.writeTextFile({path: path.join(root, 'src', 'app.ts'), content: 'cancelled', signal: controller.signal}),
    error => error.code === 'cancelled');
  assert.deepEqual(staged.listChanges(), []);
  await staged.writeTextFile({path: path.join(root, 'src', 'app.ts'), content: 'staged'});
  staged.discard();
  assert.throws(() => staged.listChanges(), error => error.code === 'workspace_denied');
  await assert.rejects(staged.readTextFile({path: path.join(root, 'src', 'app.ts')}), error => error.code === 'workspace_denied');
  await assert.rejects(staged.writeTextFile({path: path.join(root, 'src', 'app.ts'), content: 'later'}), error => error.code === 'workspace_denied');
});

test('staged proposals reject unsafe paths, duplicates, tampering and oversized content', () => {
  const hash = text=>createHash('sha256').update(text).digest('hex');
  const change={path:'src/file.js',content:'new',baseContent:'old',baseSha256:hash('old'),stagedSha256:hash('new')};
  assert.deepEqual(validateAcpStagedChanges([change]),[change]);
  for(const bad of [
    {...change,path:'../escape'}, {...change,path:'.env'}, {...change,path:'/absolute'},
    {...change,path:'src\\file'}, {...change,stagedSha256:hash('other')},
    {...change,baseContent:'tampered'}, {...change,extra:true},
    {...change,content:'x'.repeat(256*1024+1),stagedSha256:hash('x'.repeat(256*1024+1))}
  ]) assert.throws(()=>validateAcpStagedChanges([bad]),e=>e.code==='provider_effect_unknown');
  assert.throws(()=>validateAcpStagedChanges([change,change]),/duplicate/);
  assert.throws(()=>validateAcpStagedChanges(null),/missing/);
});

test('discard checkpoints require terminal tasks and the exact digest, and replay safely', async () => {
  const hash=text=>createHash('sha256').update(text).digest('hex');
  const change={path:'src/file.js',content:'new',baseContent:'old',baseSha256:hash('old'),stagedSha256:hash('new')};
  let state={loop_state:{status:'running'},task_state:{plan_hash:'plan',tasks:{work:{state:'running',title:'Work',staged_changes:[change]}}}};
  const memory={getMission:async()=>state,mutateMission:async(_p,_m,update)=>{state=update(state);}};
  const args={projectId:'project',missionId:'mission',actor:'local-reviewer'};
  const proposal=await readMissionStagedProposals(memory,'project','mission');
  await assert.rejects(discardMissionStagedProposals(memory,{...args,expectedDigest:proposal.proposal_digest}),e=>e.code==='mission_not_terminal');
  state={...state,loop_state:{status:'completed'},task_state:{...state.task_state,tasks:{work:{...state.task_state.tasks.work,state:'succeeded'}}}};
  await assert.rejects(discardMissionStagedProposals(memory,{...args,expectedDigest:'0'.repeat(64)}),e=>e.code==='mission_proposal_changed');
  await assert.rejects(discardMissionStagedProposals(memory,{...args,expectedDigest:'invalid'}),e=>e.code==='invalid_proposal_digest');
  await assert.rejects(discardMissionStagedProposals(memory,{...args,actor:'',expectedDigest:proposal.proposal_digest}),e=>e.code==='invalid_proposal_actor');
  const receipt=await discardMissionStagedProposals(memory,{...args,expectedDigest:proposal.proposal_digest});
  assert.equal(receipt.replayed,false);
  assert.deepEqual(receipt.files,['src/file.js']);
  assert.equal(state.task_state.tasks.work.staged_proposal_status,'discarded');
  assert.deepEqual((await readMissionStagedProposals(memory,'project','mission')).proposals,[]);
  assert.equal((await discardMissionStagedProposals(memory,{...args,expectedDigest:proposal.proposal_digest})).replayed,true);
});

test('proposal reads reject missing missions and tolerate absent task state', async () => {
  await assert.rejects(readMissionStagedProposals({getMission:async()=>null},'p','m'),e=>e.code==='mission_not_found');
  assert.deepEqual(await readMissionStagedProposals({getMission:async()=>({})},'p','m'),
    {project_id:'p',mission_id:'m',plan_hash:null,proposals:[]});
});
