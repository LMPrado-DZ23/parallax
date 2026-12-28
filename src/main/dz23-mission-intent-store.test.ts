import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rmdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Dz23MissionIntentStore, assertResumableMissionIntent } from './dz23-mission-intent-store'

const roots: string[] = []
async function setup() {
  const root = await mkdtemp(resolve(tmpdir(), 'dz23-intents-'))
  roots.push(root)
  return {root, store: new Dz23MissionIntentStore(root, 'parallax-0123456789abcdef0123456789abcdef')}
}
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, {recursive:true, force:true}) })

describe('Dz23MissionIntentStore', () => {
  it('treats hexadecimal job ID casing as the same receipt during admission', async () => {
    const {root,store}=await setup()
    const job='job-abcdef01-2345-4678-9abc-def012345678'
    await store.prepare('mission-one','a'.repeat(64))
    await store.prepare('mission-two','b'.repeat(64))
    await store.admit('mission-one','a'.repeat(64),job,'running')
    const restarted=new Dz23MissionIntentStore(root,'parallax-0123456789abcdef0123456789abcdef')
    await expect(restarted.admit('mission-two','b'.repeat(64),job.toUpperCase().replace('JOB-','job-'),'running')).rejects.toThrow(/another mission/)
    await expect(restarted.admit('mission-one','a'.repeat(64),job.toUpperCase().replace('JOB-','job-'),'completed')).resolves.toMatchObject({phase:'admitted'})
    expect(await restarted.pending()).toMatchObject([{mission_id:'mission-two'}])
  })

  it('rejects case-aliased duplicate job receipts in a recovered ledger without rewriting it', async () => {
    const {root,store}=await setup()
    const job='job-abcdef01-2345-4678-9abc-def012345678'
    await store.prepare('mission-one','a'.repeat(64))
    await store.prepare('mission-two','b'.repeat(64))
    await store.admit('mission-one','a'.repeat(64),job,'running')
    const path=resolve(root,'parallax-mission-intents.json')
    const file=JSON.parse(await readFile(path,'utf8'))
    Object.assign(file.operations[1],{phase:'admitted',job_id:job.toUpperCase().replace('JOB-','job-'),job_status:'running'})
    const corrupted=JSON.stringify(file)
    await writeFile(path,corrupted)
    await expect(store.pending()).rejects.toThrow(/duplicate/)
    await expect(store.prepare('mission-three','c'.repeat(64))).rejects.toThrow(/duplicate/)
    expect(await readFile(path,'utf8')).toBe(corrupted)
  })
  it.skipIf(process.platform === 'win32')('rejects a symlinked mission ledger without reading its target', async () => {
    const {root, store} = await setup()
    const target = resolve(root, 'outside.json')
    await writeFile(target, '{"version":1,"project_id":"parallax-0123456789abcdef0123456789abcdef","operations":[]}')
    await symlink(target, resolve(root, 'parallax-mission-intents.json'))
    await expect(store.pending()).rejects.toThrow(/regular file/)
    await expect(store.prepare('mission-one', 'a'.repeat(64))).rejects.toThrow(/regular file/)
    expect(await readFile(target, 'utf8')).toContain('"operations":[]')
  })

  it('preserves and rejects a corrupted ledger with duplicate mission receipts', async () => {
    const {root,store} = await setup()
    await store.prepare('mission-one','a'.repeat(64))
    const path=resolve(root,'parallax-mission-intents.json')
    const file=JSON.parse(await readFile(path,'utf8'))
    file.operations.push({...file.operations[0],idempotency_key_sha256:'b'.repeat(64)})
    const corrupted=JSON.stringify(file)
    await writeFile(path,corrupted)
    await expect(store.pending()).rejects.toThrow(/duplicate/)
    await expect(store.prepare('mission-two','c'.repeat(64))).rejects.toThrow(/duplicate/)
    expect(await readFile(path,'utf8')).toBe(corrupted)
  })
  it('rejects a job receipt already bound to another mission', async () => {
    const {store} = await setup()
    const job = `job-${'a'.repeat(36)}`
    await store.prepare('mission-one','a'.repeat(64))
    await store.prepare('mission-two','b'.repeat(64))
    await store.admit('mission-one','a'.repeat(64),job,'running')
    await expect(store.admit('mission-two','b'.repeat(64),job,'running')).rejects.toThrow(/another mission/)
    expect(await store.pending()).toMatchObject([{mission_id:'mission-two',phase:'pending'}])
  })

  it('rejects changing the original key of an admitted intent', async () => {
    const {store} = await setup()
    await store.prepare('mission-one','a'.repeat(64),'b'.repeat(64))
    await store.admit('mission-one','a'.repeat(64),`job-${'c'.repeat(36)}`,'running')
    await expect(store.prepare('mission-one','a'.repeat(64),'d'.repeat(64))).rejects.toThrow(/key conflict/)
    await expect(store.prepare('mission-one','a'.repeat(64))).rejects.toThrow(/key conflict/)
    await expect(store.prepare('mission-one','a'.repeat(64),'b'.repeat(64))).resolves.toMatchObject({phase:'admitted'})
  })
  it('rejects reuse of an original key across missions even with concurrent stores', async () => {
    const {root,store}=await setup()
    const other=new Dz23MissionIntentStore(root,'parallax-0123456789abcdef0123456789abcdef')
    const key='f'.repeat(64)
    const results=await Promise.allSettled([
      store.prepare('mission-one','a'.repeat(64),key),
      other.prepare('mission-two','b'.repeat(64),key),
    ])
    expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1)
    expect(results.filter(result=>result.status==='rejected')).toHaveLength(1)
    expect(await store.getByOriginalKey(key)).toMatchObject({original_key_sha256:key})
  })

  it('waits for an external ledger lock before modifying the file', async () => {
    const {root,store} = await setup()
    const lock = resolve(root,'parallax-mission-intents.json.lock')
    await mkdir(lock)
    let finished = false
    const pending = store.prepare('mission-one','a'.repeat(64)).then(value => { finished = true; return value })
    await new Promise(done => setTimeout(done,75))
    expect(finished).toBe(false)
    await rmdir(lock)
    await expect(pending).resolves.toMatchObject({phase:'pending'})
  })

  it('serializes writes from separate sessions using the same project ledger', async () => {
    const {root, store} = await setup()
    const other = new Dz23MissionIntentStore(root, 'parallax-0123456789abcdef0123456789abcdef')
    await Promise.all([store.prepare('mission-one', 'a'.repeat(64)), other.prepare('mission-two', 'b'.repeat(64))])
    expect((await store.pending()).map(item => item.mission_id).sort()).toEqual(['mission-one', 'mission-two'])
  })

  it('rejects conflicting concurrent starts for the same mission', async () => {
    const {root, store} = await setup()
    const other = new Dz23MissionIntentStore(root, 'parallax-0123456789abcdef0123456789abcdef')
    const results = await Promise.allSettled([store.prepare('mission-one', 'a'.repeat(64)), other.prepare('mission-one', 'b'.repeat(64))])
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await store.pending()).toHaveLength(1)
  })

  it('persists only a digest and recovers pending intent after a new store instance', async () => {
    const {root, store} = await setup()
    await store.prepare('mission-one', 'a'.repeat(64))
    const raw = await readFile(resolve(root, 'parallax-mission-intents.json'), 'utf8')
    expect(raw).toContain('a'.repeat(64))
    expect(raw).not.toContain('secret prompt')
    expect(await new Dz23MissionIntentStore(root, 'parallax-0123456789abcdef0123456789abcdef').pending()).toHaveLength(1)
  })
  it('blocks a different request while a mission start is unresolved', async () => {
    const {store} = await setup()
    await store.prepare('mission-one', 'a'.repeat(64))
    await expect(store.prepare('mission-one', 'a'.repeat(64))).rejects.toThrow(/reconcile/)
    await expect(store.prepare('mission-one', 'b'.repeat(64))).rejects.toThrow(/unresolved/)
  })
  it('marks a matching durable receipt admitted and validates status', async () => {
    const {store} = await setup()
    await store.prepare('mission-one', 'c'.repeat(64))
    await store.admit('mission-one', 'c'.repeat(64), `job-${'a'.repeat(36)}`, 'running')
    await expect(store.pending()).resolves.toHaveLength(0)
    await expect(store.admit('mission-one', 'c'.repeat(64), `job-${'b'.repeat(36)}`, 'invented')).rejects.toThrow(/receipt/)
    await expect(store.admit('mission-one', 'c'.repeat(64), `job-${'b'.repeat(36)}`, 'running')).rejects.toThrow(/conflicting/)
    await expect(store.admit('mission-one', 'c'.repeat(64), `job-${'a'.repeat(36)}`, 'running')).resolves.toMatchObject({phase:'admitted'})
  })
})

describe('durable resume authorization',()=>{
  it('requires the admitted job and rejects pending or changed receipts',async()=>{
    const {store}=await setup()
    const hash='a'.repeat(64)
    const job='job-abcdef01-2345-4678-9abc-def012345678'
    await store.prepare('resume-test',hash)
    expect(()=>assertResumableMissionIntent(null,job)).toThrow()
    expect(()=>assertResumableMissionIntent({phase:'pending'} as never,job)).toThrow()
    const admitted=await store.admit('resume-test',hash,job,'paused')
    expect(()=>assertResumableMissionIntent(admitted,job)).not.toThrow()
    expect(()=>assertResumableMissionIntent(admitted,'job-other')).toThrow()
    await store.beginResume('resume-test',hash,job)
    expect(()=>assertResumableMissionIntent({...admitted,resume_pending:true},job)).toThrow()
  })
})
