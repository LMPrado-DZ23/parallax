import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AcpRoutingMetadataStore, validateAcpRoutingMetadataInput, ACP_ROUTING_METADATA_MAX_CAPABILITIES, ACP_ROUTING_METADATA_MAX_FILE_BYTES, ACP_ROUTING_METADATA_MAX_PROFILES, type AcpRoutingMetadataInput } from './dz23-acp-routing-metadata'

const dirs: string[] = []
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'parallax-acp-metadata-'))
  dirs.push(dir)
  const file = join(dir, 'nested', 'routing.json')
  return { file, store: new AcpRoutingMetadataStore(file) }
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))) })

const id = (n = 1) => `parallax-acp-${n.toString(16).padStart(32, '0')}`
const metadata = (profileId = id(), patch: Record<string, unknown> = {}): AcpRoutingMetadataInput => {
  const costSource = 'operator_declared'
  const usdPerDispatch = 0.25
  return {
    profileId, capabilities: ['review', 'summarize'], supportedComplexity: [1, 3] as const,
    declaredVendor: 'operator says vendor', declaredModel: 'operator says model', executableDigest: 'sha256:declared-only',
    costSource: costSource as AcpRoutingMetadataInput['costSource'], usdPerDispatch, evidenceReference: { ref: 'local://evidence/123', costSource: costSource as AcpRoutingMetadataInput['costSource'], usdPerDispatch },
    validUntil: '2099-01-01T00:00:00.000Z', ...patch,
  }
}
const allow = () => true

describe('AcpRoutingMetadataStore', () => {
  it('validates renderer declarations before they can be shown in a consent dialog', () => {
    expect(validateAcpRoutingMetadataInput(metadata())).toMatchObject({ profileId: id(), declaredVendor: 'operator says vendor' })
    expect(() => validateAcpRoutingMetadataInput(metadata(id(), { declaredVendor: 'Vendor\nConfirm this' }))).toThrow(/declared vendor/i)
    expect(() => validateAcpRoutingMetadataInput(metadata(id(), { usdPerDispatch: Number.NaN }))).toThrow(/USD/i)
    expect(() => validateAcpRoutingMetadataInput(metadata(id(), { surprise: 'unreviewed value' }))).toThrow(/unknown/i)
    expect(() => validateAcpRoutingMetadataInput(metadata(id(), { validUntil: '2000-01-01T00:00:00.000Z' }))).toThrow(/expired/i)
  })

  it('sets, gets, lists, removes and validates canonical profile IDs', async () => {
    const { store } = await fixture()
    const saved = await store.set(metadata(), allow)
    expect(saved.declaredVendor).toContain('operator says')
    expect(await store.get(id())).toEqual(saved)
    expect((await store.list()).map(x => x.profileId)).toEqual([id()])
    expect(await store.remove(id(), allow)).toBe(true)
    expect(await store.remove(id(), allow)).toBe(false)
    await expect(store.get('arbitrary-id')).rejects.toThrow(/profile ID/i)
  })

  it('enforces capability, profile-count, and file-size bounds', async () => {
    const { store, file } = await fixture()
    await expect(store.set(metadata(id(), { capabilities: Array.from({ length: ACP_ROUTING_METADATA_MAX_CAPABILITIES + 1 }, (_, i) => `cap-${i}`) }), allow)).rejects.toThrow(/capabilities/i)
    await expect(store.set(metadata(id(), { capabilities: ['x'.repeat(97)] }), allow)).rejects.toThrow(/capability/i)
    const full = new AcpRoutingMetadataStore(file)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, JSON.stringify({
      version: 1,
      profiles: Array.from({ length: ACP_ROUTING_METADATA_MAX_PROFILES }, (_, n) => metadata(id(n + 1))),
    }))
    await expect(full.set(metadata(id(ACP_ROUTING_METADATA_MAX_PROFILES + 1)), allow)).rejects.toThrow(/limit/i)
    const oversized = join(file, '..', 'oversized.json')
    await writeFile(oversized, ' '.repeat(ACP_ROUTING_METADATA_MAX_FILE_BYTES + 1))
    await expect(new AcpRoutingMetadataStore(oversized).list()).rejects.toThrow(/file limit/i)
  }, 20_000)

  it('rejects unauthorized mutations and expired or mismatched cost evidence', async () => {
    const { store, file } = await fixture()
    await expect(store.set(metadata(), () => false)).rejects.toThrow(/unauthorized/i)
    await expect(store.remove(id(), undefined as never)).rejects.toThrow(/unauthorized/i)
    await expect(store.set(metadata(id(), { validUntil: '2000-01-01T00:00:00.000Z' }) as AcpRoutingMetadataInput, allow)).rejects.toThrow(/expired/i)
    await expect(store.set(metadata(id(), { evidenceReference: { ref: 'e', costSource: 'subscription', usdPerDispatch: 0.25 } }) as AcpRoutingMetadataInput, allow)).rejects.toThrow(/mismatch/i)
    await expect(store.set(metadata(id(), { evidenceReference: { ref: 'e', costSource: 'operator_declared', usdPerDispatch: 0.5 } }) as AcpRoutingMetadataInput, allow)).rejects.toThrow(/mismatch/i)
    await expect(readFile(file)).rejects.toThrow()
  })

  it('preserves corrupt and unsupported-version files on reads and attempted writes', async () => {
    const { store, file } = await fixture()
    await import('node:fs/promises').then(fs => fs.mkdir(join(file, '..'), { recursive: true }))
    const bytes = Buffer.from('{broken json')
    await writeFile(file, bytes)
    await expect(store.list()).rejects.toThrow(/corrupt/i)
    await expect(store.set(metadata(), allow)).rejects.toThrow(/corrupt/i)
    expect(await readFile(file)).toEqual(bytes)
    const versionBytes = Buffer.from('{"version":99,"profiles":[]}')
    await writeFile(file, versionBytes)
    await expect(store.list()).rejects.toThrow(/version/i)
    expect(await readFile(file)).toEqual(versionBytes)
  })

  it('keeps expired metadata removable and replaceable without treating it as route-ready', async () => {
    const { store, file } = await fixture()
    await store.set(metadata(), allow)
    const persisted = JSON.parse(await readFile(file, 'utf8'))
    persisted.profiles[0].validUntil = '2000-01-01T00:00:00.000Z'
    await writeFile(file, JSON.stringify(persisted))
    expect((await store.get(id()))?.validUntil).toBe('2000-01-01T00:00:00.000Z')
    await expect(store.set(metadata(id(), { validUntil: '2099-01-01T00:00:00.000Z' }), allow)).resolves.toMatchObject({ profileId: id() })
    expect((await store.get(id()))?.validUntil).toBe('2099-01-01T00:00:00.000Z')
    persisted.profiles[0].validUntil = '2000-01-01T00:00:00.000Z'
    await writeFile(file, JSON.stringify(persisted))
    await expect(store.remove(id(), allow)).resolves.toBe(true)
    expect(await store.list()).toHaveLength(0)
  })

  it('persists atomically and serializes concurrent mutations across store instances', async () => {
    const { store, file } = await fixture()
    const other = new AcpRoutingMetadataStore(file)
    const calls: number[] = []
    const auth = async (_op: 'set' | 'remove', profileId: string) => {
      calls.push(Number.parseInt(profileId.slice(-2), 16))
      await new Promise(resolve => setTimeout(resolve, 2))
      return true
    }
    await Promise.all(Array.from({ length: 32 }, (_, n) => (n % 2 ? store : other).set(metadata(id(n + 1)), auth)))
    const listed = await store.list()
    expect(listed).toHaveLength(32)
    expect(new Set(listed.map(item => item.profileId)).size).toBe(32)
    expect(calls).toHaveLength(32)
    const persisted = JSON.parse(await readFile(file, 'utf8'))
    expect(persisted.version).toBe(1)
    expect(persisted.profiles).toHaveLength(32)
    expect(await import('node:fs/promises').then(fs => fs.readdir(join(file, '..')))).toEqual(['routing.json'])
  }, 60_000) // 32 serialized filesystem transactions under full-suite I/O contention.
})
