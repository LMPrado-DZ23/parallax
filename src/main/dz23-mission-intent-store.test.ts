import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rmdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'

const roots: string[] = []
async function setup() {
  const root = await mkdtemp(resolve(tmpdir(), 'dz23-intents-'))
  roots.push(root)
  return {root, store: new Dz23MissionIntentStore(root, 'parallax-0123456789abcdef0123456789abcdef')}
}
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, {recursive:true, force:true}) })

describe('Dz23MissionIntentStore', () => {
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
