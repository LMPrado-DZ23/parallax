import {fork} from 'node:child_process'
import {mkdir, mkdtemp, readFile, rm, rmdir, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build} from 'esbuild'
import {afterAll, beforeAll, describe, expect, it} from 'vitest'
import {AcpRoutingMetadataStore} from './dz23-acp-routing-metadata'

let root: string
let worker: string
const children = new Set<ReturnType<typeof fork>>()
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'parallax-routing-process-'))
  worker = join(root, 'worker.cjs')
  const result = await build({stdin: {contents: `
    import {AcpRoutingMetadataStore} from './src/main/dz23-acp-routing-metadata'
    const store = new AcpRoutingMetadataStore(process.argv[2]);
    process.on('message', async () => {
      const n = process.argv[3];
      const profileId = 'parallax-acp-' + n.padStart(32, '0');
      try {
        await store.set({profileId, capabilities:['code'], supportedComplexity:[1,2],
          declaredVendor:'fixture', declaredModel:n, costSource:'operator_declared', usdPerDispatch:0.01,
          evidenceReference:{ref:'fixture:'+n,costSource:'operator_declared',usdPerDispatch:0.01},
          validUntil:'2099-01-01T00:00:00.000Z'}, () => true);
        process.send({ok:true}, () => process.disconnect());
      } catch (e) { process.send({ok:false,error:String(e.message)}, () => process.disconnect()); }
    });
    process.send({ready:true});
  `, resolveDir:process.cwd(), loader:'ts'}, bundle:true, platform:'node', format:'cjs', write:false})
  await writeFile(worker, result.outputFiles[0].contents)
}, 30000)
afterAll(async () => {
  for (const child of children) child.kill()
  if (root) await rm(root, {recursive:true, force:true})
})

function start(file: string, n: number) {
  const child = fork(worker, [file, String(n)], {stdio:['ignore','ignore','pipe','ipc']})
  children.add(child)
  let readyResolve!: () => void
  let doneResolve!: (value: {ok:boolean; error?:string}) => void
  let fail!: (error: Error) => void
  const ready = new Promise<void>((resolve, reject) => {readyResolve=resolve; fail=reject})
  const done = new Promise<{ok:boolean; error?:string}>((resolve, reject) => {
    doneResolve=resolve
    const rejectReady = fail
    fail = error => {rejectReady(error); reject(error)}
  })
  void done.catch(() => undefined)
  const timer = setTimeout(() => child.kill(), 60000)
  let received = false
  child.on('message', message => {
    const data = message as {ready?:boolean; ok:boolean; error?:string}
    if (data.ready) readyResolve()
    else { received=true; doneResolve(data) }
  })
  child.on('error', fail)
  child.on('exit', (code, signal) => {
    clearTimeout(timer); children.delete(child)
    if (!received) fail(new Error(`worker exited ${code}/${signal}`))
  })
  return {ready, done, go:() => child.send('go')}
}

describe('ACP routing metadata across processes', () => {
  it('waits for an existing lock and preserves concurrent profile writes', async () => {
    const dir = await mkdtemp(join(root, 'race-'))
    const file = join(dir, 'routing.json')
    const lock = `${file}.lock`
    await mkdir(lock)
    const workers = Array.from({length:6}, (_, i) => start(file, i+1))
    await Promise.all(workers.map(w => w.ready))
    workers.forEach(w => w.go())
    try {
      await new Promise(resolve => setTimeout(resolve, 100))
      await expect(readFile(file)).rejects.toMatchObject({code:'ENOENT'})
    } finally { await rmdir(lock) }
    const results = await Promise.all(workers.map(w => w.done))
    expect(results.filter(result => !result.ok)).toEqual([])
    expect(await new AcpRoutingMetadataStore(file).list()).toHaveLength(6)
  }, 90000)

  it('waits through a slow lock holder without losing the pending write', async () => {
    const dir = await mkdtemp(join(root, 'slow-lock-'))
    const file = join(dir, 'routing.json')
    const lock = `${file}.lock`
    await mkdir(lock)
    const worker = start(file, 7)
    await worker.ready
    worker.go()
    try {
      await new Promise(resolve => setTimeout(resolve, 6200))
      await expect(readFile(file)).rejects.toMatchObject({code:'ENOENT'})
    } finally { await rmdir(lock) }
    expect(await worker.done).toEqual({ok:true})
    expect(await new AcpRoutingMetadataStore(file).list()).toHaveLength(1)
  }, 90000)
})
