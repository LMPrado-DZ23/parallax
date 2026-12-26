import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn, execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {withDirLock} from '../src/locks.js';

const moduleUrl = new URL('../src/locks.js', import.meta.url).href;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function worker(dir, body, {disableSqlite = false} = {}) {
  const source = `import {withDirLock} from ${JSON.stringify(moduleUrl)}; ${body}`;
  const child = spawn(process.execPath, [...(disableSqlite ? ['--no-experimental-sqlite'] : []), '--input-type=module', '-e', source], {env: process.env});
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { errors += chunk; });
  const closed = once(child, 'close').then(([code]) => ({code, errors}));
  return {child, closed, output: () => output};
}

async function waitFor(predicate) {
  const deadline = Date.now() + 60000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('worker observation timed out');
    await delay(20);
  }
}

test('a third process cannot enter while stale recovery has moved the directory', {timeout: 180000}, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-lock-protocol-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const crash = worker(dir, `await withDirLock(${JSON.stringify(dir)}, async () => process.exit(86));`);
  assert.equal((await crash.closed).code, 86);
  await delay(20);
  const rename = fs.rename.bind(fs);
  let moved, resumeMove;
  const moveObserved = new Promise(resolve => { moved = resolve; });
  const resume = new Promise(resolve => { resumeMove = resolve; });
  t.mock.method(fs, 'rename', async (from, to) => {
    const result = await rename(from, to);
    if (from === path.join(dir, '.lock') && String(to).includes('.stale-')) {
      moved();
      await resume;
    }
    return result;
  });
  let entered, finish;
  const holderEntered = new Promise(resolve => { entered = resolve; });
  const holderGate = new Promise(resolve => { finish = resolve; });
  const recovery = withDirLock(dir, async () => { entered(); await holderGate; }, {staleMs: 1, timeoutMs: 60000});
  let third;
  try {
    await Promise.race([moveObserved, recovery.then(() => { throw new Error('recovery ended before stale move'); })]);
    third = worker(dir, `console.log('attempt'); await withDirLock(${JSON.stringify(dir)}, async () => console.log('entered'), {timeoutMs: 60000, staleMs: 1});`);
    await waitFor(() => third.output().includes('attempt'));
    await delay(200);
    assert.equal(third.output().includes('entered'), false, 'guard covers the stale rename window');
    resumeMove();
    await holderEntered;
    await delay(200);
    assert.equal(third.output().includes('entered'), false, 'guard covers the recovered holder');
    finish();
    await recovery;
    const result = await third.closed;
    assert.equal(result.code, 0, result.errors);
    assert.match(third.output(), /entered/);
  } finally {
    resumeMove(); finish();
    await recovery.catch(() => {});
    if (third && third.child.exitCode === null) third.child.kill();
    if (third) await third.closed;
  }
});

test('filesystem-only protocol excludes both SQLite-enabled and disabled processes', {timeout:180000}, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-lock-no-sqlite-'));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  const holder = worker(dir, `await withDirLock(${JSON.stringify(dir)}, async () => {
    console.log('entered'); await new Promise(resolve => process.stdin.once('data',resolve)); process.stdin.destroy();
  });`, {disableSqlite:true});
  let contender;
  try {
    await waitFor(() => holder.output().includes('entered'));
    contender = worker(dir, `console.log('attempt'); await withDirLock(${JSON.stringify(dir)}, async () => console.log('entered')); `);
    await waitFor(() => contender.output().includes('attempt'));
    await delay(200);
    assert.equal(contender.output().includes('entered'),false);
    holder.child.stdin.end('release');
    assert.equal((await holder.closed).code,0);
    const result=await contender.closed;
    assert.equal(result.code,0,result.errors);
    assert.match(contender.output(),/entered/);
    assert.equal((await fs.lstat(path.join(dir,'.lock-protocol.sqlite'))).isDirectory(),true);
  } finally {
    if(holder.child.exitCode===null) holder.child.kill();
    if(contender && contender.child.exitCode===null) contender.child.kill();
    await holder.closed;
    if(contender) await contender.closed;
  }
});

test('filesystem-only protocol never reaps an abandoned guard or replaces a SQLite guard', {timeout:180000}, async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-lock-no-sqlite-crash-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const crash=worker(dir,`await withDirLock(${JSON.stringify(dir)},async()=>process.exit(86));`,{disableSqlite:true});
  assert.equal((await crash.closed).code,86);
  await assert.rejects(withDirLock(dir,async()=>assert.fail('entered abandoned guard'),{timeoutMs:30}),{code:'lock_timeout'});
  // This isolated test owns the only worker and has observed its process exit.
  // Administrative recovery removes only the abandoned protocol hold, never the marker.
  const held=path.join(dir,'.lock-protocol.sqlite','held');
  const owner=JSON.parse(await fs.readFile(path.join(held,'owner.json'),'utf8'));
  assert.equal(Number.isInteger(owner.pid),true);
  await fs.unlink(path.join(held,'owner.json'));
  await fs.rmdir(held);
  let recovered=false;
  await withDirLock(dir,async()=>{recovered=true;},{staleMs:1,timeoutMs:10000});
  assert.equal(recovered,true);
  assert.equal((await fs.lstat(path.dirname(held))).isDirectory(),true);
  const other=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-lock-existing-sqlite-'));
  t.after(()=>fs.rm(other,{recursive:true,force:true}));
  await fs.writeFile(path.join(other,'.lock-protocol.sqlite'),'existing guard');
  const disabled=worker(other,`await withDirLock(${JSON.stringify(other)},async()=>console.log('entered'));`,{disableSqlite:true});
  const result=await disabled.closed;
  assert.notEqual(result.code,0);
  assert.match(result.errors,/lock_guard_sqlite_required/);
  assert.equal(await fs.readFile(path.join(other,'.lock-protocol.sqlite'),'utf8'),'existing guard');
});

test('portable filesystem snapshot migrates to a fresh SQLite-disabled state directory', {timeout:180000}, async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-lock-migration-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const {createMemoryStore}=await import('../src/memory-store-factory.js');
  const source=await createMemoryStore({stateDir:path.join(root,'source'),memoryStore:'filesystem'});
  await source.initProject('migration-project',{summary:'preserved'});
  const snapshot=await source.exportSnapshot();
  const snapshotPath=path.join(root,'snapshot.json');
  await fs.writeFile(snapshotPath,JSON.stringify(snapshot));
  const moduleUrl=new URL('../src/memory-store-factory.js',import.meta.url).href;
  const lockUrl=new URL('../src/locks.js',import.meta.url).href;
  const script=`import fs from 'node:fs/promises';
    import path from 'node:path';
    import {withDirLock} from ${JSON.stringify(lockUrl)};
    import {createMemoryStore} from ${JSON.stringify(moduleUrl)};
    const [snapshotPath,stateDir]=process.argv.slice(1);
    const store=await createMemoryStore({stateDir,memoryStore:'filesystem'});
    await store.importSnapshot(JSON.parse(await fs.readFile(snapshotPath,'utf8')));
    await withDirLock(path.join(stateDir,'projects','migration-project'),async()=>{});
    console.log(JSON.stringify(await store.getProject('migration-project')));`;
  const target=path.join(root,'target');
  const {stdout}=await promisify(execFile)(process.execPath,['--no-experimental-sqlite','--input-type=module','-e',script,snapshotPath,target],{timeout:120000});
  assert.equal(JSON.parse(stdout).summary,'preserved');
  assert.equal((await fs.lstat(path.join(target,'projects','migration-project','.lock-protocol.sqlite'))).isDirectory(),true);
  assert.equal((await source.getProject('migration-project')).summary,'preserved');
});
