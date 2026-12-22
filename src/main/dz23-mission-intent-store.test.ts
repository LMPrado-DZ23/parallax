import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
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
    await expect(store.prepare('mission-one', 'b'.repeat(64))).rejects.toThrow(/unresolved/)
  })
  it('marks a matching durable receipt admitted and validates status', async () => {
    const {store} = await setup()
    await store.prepare('mission-one', 'c'.repeat(64))
    await store.admit('mission-one', 'c'.repeat(64), `job-${'a'.repeat(36)}`, 'running')
    await expect(store.pending()).resolves.toHaveLength(0)
    await expect(store.admit('mission-one', 'c'.repeat(64), `job-${'b'.repeat(36)}`, 'invented')).rejects.toThrow(/receipt/)
  })
})
