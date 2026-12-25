import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

export const ACP_ROUTING_METADATA_VERSION = 1
export const ACP_ROUTING_METADATA_MAX_FILE_BYTES = 1_048_576
export const ACP_ROUTING_METADATA_MAX_PROFILES = 256
export const ACP_ROUTING_METADATA_MAX_CAPABILITIES = 64

export type AcpRoutingCostSource = 'provider_price_table' | 'operator_declared' | 'local_execution' | 'subscription'

export type AcpRoutingMetadata = Readonly<{
  profileId: string
  capabilities: readonly string[]
  supportedComplexity: readonly (1 | 2 | 3 | 4)[]
  declaredVendor: string
  declaredModel: string
  executableDigest?: string
  costSource: AcpRoutingCostSource
  usdPerDispatch: number
  evidenceReference: Readonly<{ ref: string; costSource: AcpRoutingCostSource; usdPerDispatch: number }>
  validUntil: string
}>

export type AcpRoutingMetadataInput = AcpRoutingMetadata
export type AcpRoutingAuthorization = (operation: 'set' | 'remove', profileId: string) => boolean | Promise<boolean>

type StoreFile = { version: 1; profiles: AcpRoutingMetadata[] }
const PROFILE_ID = /^parallax-acp-[a-f0-9]{32}$/
const COST_SOURCES = new Set<AcpRoutingCostSource>(['provider_price_table', 'operator_declared', 'local_execution', 'subscription'])
const writeQueues = new Map<string, Promise<void>>()
const LOCK_WAIT_MS = 30_000

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0)!
    if (codePoint <= 0x1f || codePoint === 0x7f) return true
  }
  return false
}

function boundedString(value: unknown, max: number, label: string): asserts value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || value.trim() !== value || hasControlCharacters(value)) {
    throw new TypeError(`invalid ${label}`)
  }
}

function validateProfileId(profileId: unknown): asserts profileId is string {
  if (typeof profileId !== 'string' || !PROFILE_ID.test(profileId)) throw new TypeError('invalid ACP profile ID')
}

function validateMetadata(value: unknown, now: number, allowExpired = false): AcpRoutingMetadata {
  if (!record(value) || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) throw new TypeError('invalid ACP routing metadata')
  const allowedKeys = new Set(['profileId', 'capabilities', 'supportedComplexity', 'declaredVendor', 'declaredModel', 'executableDigest', 'costSource', 'usdPerDispatch', 'evidenceReference', 'validUntil'])
  if (Object.keys(value).some(key => !allowedKeys.has(key))) throw new TypeError('unknown ACP routing metadata field')
  validateProfileId(value.profileId)
  if (!Array.isArray(value.capabilities) || value.capabilities.length > ACP_ROUTING_METADATA_MAX_CAPABILITIES) throw new RangeError('invalid capabilities')
  const capabilities = value.capabilities.map(item => { boundedString(item, 96, 'capability'); return item })
  if (new Set(capabilities).size !== capabilities.length) throw new TypeError('duplicate capability')
  if (!Array.isArray(value.supportedComplexity) || value.supportedComplexity.length < 1 || value.supportedComplexity.length > 4 ||
      value.supportedComplexity.some(item => !Number.isInteger(item) || Number(item) < 1 || Number(item) > 4) ||
      new Set(value.supportedComplexity).size !== value.supportedComplexity.length) throw new TypeError('invalid supported complexity')
  boundedString(value.declaredVendor, 128, 'declared vendor')
  boundedString(value.declaredModel, 192, 'declared model')
  if (value.executableDigest !== undefined) boundedString(value.executableDigest, 256, 'executable digest')
  if (typeof value.costSource !== 'string' || !COST_SOURCES.has(value.costSource as AcpRoutingCostSource)) throw new TypeError('invalid cost source')
  if (typeof value.usdPerDispatch !== 'number' || !Number.isFinite(value.usdPerDispatch) || value.usdPerDispatch < 0 || value.usdPerDispatch > 1_000_000) {
    throw new TypeError('invalid USD per dispatch')
  }
  if (!record(value.evidenceReference) || (Object.getPrototypeOf(value.evidenceReference) !== Object.prototype && Object.getPrototypeOf(value.evidenceReference) !== null) ||
      Object.keys(value.evidenceReference).some(key => !['ref', 'costSource', 'usdPerDispatch'].includes(key))) throw new TypeError('invalid evidence reference')
  boundedString(value.evidenceReference.ref, 512, 'evidence reference')
  if (value.evidenceReference.costSource !== value.costSource || value.evidenceReference.usdPerDispatch !== value.usdPerDispatch) {
    throw new TypeError('evidence source or amount mismatch')
  }
  boundedString(value.validUntil, 40, 'validity expiry')
  const expiry = Date.parse(value.validUntil)
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString() !== value.validUntil || (!allowExpired && expiry <= now)) throw new TypeError('expired or invalid evidence')
  return Object.freeze({
    profileId: value.profileId,
    capabilities: Object.freeze([...capabilities]),
    supportedComplexity: Object.freeze([...value.supportedComplexity]) as readonly (1 | 2 | 3 | 4)[],
    declaredVendor: value.declaredVendor,
    declaredModel: value.declaredModel,
    ...(value.executableDigest === undefined ? {} : { executableDigest: value.executableDigest as string }),
    costSource: value.costSource as AcpRoutingCostSource,
    usdPerDispatch: value.usdPerDispatch,
    evidenceReference: Object.freeze({ ref: value.evidenceReference.ref, costSource: value.evidenceReference.costSource as AcpRoutingCostSource,
      usdPerDispatch: value.evidenceReference.usdPerDispatch as number }),
    validUntil: value.validUntil,
  })
}

/** Validate untrusted renderer input before it is shown in an owner-consent dialog. */
export function validateAcpRoutingMetadataInput(value: unknown, now = Date.now()): AcpRoutingMetadata {
  if (!Number.isFinite(now)) throw new TypeError('invalid validation time')
  return validateMetadata(value, now)
}

function validateStore(value: unknown, now: number): StoreFile {
  if (!record(value) || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
      Object.keys(value).some(key => !['version', 'profiles'].includes(key)) || !Array.isArray(value.profiles)) throw new TypeError('invalid ACP routing metadata file')
  if (value.version !== ACP_ROUTING_METADATA_VERSION) throw new TypeError('unsupported ACP routing metadata version')
  if (value.profiles.length > ACP_ROUTING_METADATA_MAX_PROFILES) throw new RangeError('ACP routing profile limit exceeded')
  const profiles = value.profiles.map(item => validateMetadata(item, now, true))
  if (new Set(profiles.map(profile => profile.profileId)).size !== profiles.length) throw new TypeError('duplicate ACP profile ID')
  return { version: ACP_ROUTING_METADATA_VERSION, profiles }
}

async function serialized<T>(path: string, action: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(path) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>(resolveQueue => { release = resolveQueue })
  const tail = previous.then(() => current)
  writeQueues.set(path, tail)
  await previous
  try { return await action() } finally {
    release()
    if (writeQueues.get(path) === tail) writeQueues.delete(path)
  }
}

export class AcpRoutingMetadataStore {
  readonly filePath: string

  constructor(filePath: string) {
    if (typeof filePath !== 'string' || !filePath.trim()) throw new TypeError('metadata file path is required')
    this.filePath = resolve(filePath)
  }

  async get(profileId: string): Promise<AcpRoutingMetadata | undefined> {
    validateProfileId(profileId)
    return (await this.read()).profiles.find(profile => profile.profileId === profileId)
  }

  async list(): Promise<readonly AcpRoutingMetadata[]> {
    return Object.freeze((await this.read()).profiles)
  }

  async set(input: AcpRoutingMetadataInput, authorize: AcpRoutingAuthorization): Promise<AcpRoutingMetadata> {
    const prevalidated = validateAcpRoutingMetadataInput(input)
    return this.exclusive(async () => {
      if (typeof authorize !== 'function' || await authorize('set', prevalidated.profileId) !== true) throw new Error('ACP routing metadata mutation unauthorized')
      const profile = validateAcpRoutingMetadataInput(input)
      const store = await this.read()
      const index = store.profiles.findIndex(item => item.profileId === profile.profileId)
      if (index < 0 && store.profiles.length >= ACP_ROUTING_METADATA_MAX_PROFILES) throw new RangeError('ACP routing profile limit exceeded')
      const profiles = [...store.profiles]
      if (index < 0) profiles.push(profile); else profiles[index] = profile
      await this.persist({ version: ACP_ROUTING_METADATA_VERSION, profiles })
      return profile
    })
  }

  async remove(profileId: string, authorize: AcpRoutingAuthorization): Promise<boolean> {
    validateProfileId(profileId)
    return this.exclusive(async () => {
      if (typeof authorize !== 'function' || await authorize('remove', profileId) !== true) throw new Error('ACP routing metadata mutation unauthorized')
      const store = await this.read()
      const profiles = store.profiles.filter(item => item.profileId !== profileId)
      if (profiles.length === store.profiles.length) return false
      await this.persist({ version: ACP_ROUTING_METADATA_VERSION, profiles })
      return true
    })
  }

  // Serialize read-modify-write across application processes as well as within
  // this process. Never steal a lock whose owner may still be running.
  private async exclusive<T>(action: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? this.filePath.toLowerCase() : this.filePath
    return serialized(key, async () => {
      await mkdir(dirname(this.filePath), {recursive: true})
      const lock = `${this.filePath}.lock`
      // Several Windows processes can be descheduled while holding the lock.
      // Bound the wait without treating a slow owner as a stale lock.
      const deadline = performance.now() + LOCK_WAIT_MS
      while (true) {
        try { await mkdir(lock); break }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          const remaining = deadline - performance.now()
          if (remaining <= 0) throw new Error('ACP routing metadata is locked; inspect before retry')
          await new Promise(resolveDelay => setTimeout(resolveDelay, Math.min(remaining, 25 + Math.random() * 25)))
        }
      }
      try { return await action() }
      finally { await rmdir(lock) }
    })
  }

  private async read(): Promise<StoreFile> {
    let bytes: Buffer
    try { bytes = await readFile(this.filePath) } catch (error) {
      if (record(error) && error.code === 'ENOENT') return { version: ACP_ROUTING_METADATA_VERSION, profiles: [] }
      throw error
    }
    if (bytes.byteLength > ACP_ROUTING_METADATA_MAX_FILE_BYTES) throw new RangeError('ACP routing metadata file limit exceeded')
    let parsed: unknown
    try { parsed = JSON.parse(bytes.toString('utf8')) } catch { throw new SyntaxError('corrupt ACP routing metadata JSON; original file preserved') }
    try { return validateStore(parsed, Date.now()) } catch (error) {
      throw new Error(`invalid ACP routing metadata file; original file preserved: ${error instanceof Error ? error.message : 'validation failed'}`)
    }
  }

  private async persist(store: StoreFile): Promise<void> {
    const bytes = Buffer.from(`${JSON.stringify(store, null, 2)}\n`, 'utf8')
    if (bytes.byteLength > ACP_ROUTING_METADATA_MAX_FILE_BYTES) throw new RangeError('ACP routing metadata file limit exceeded')
    await mkdir(dirname(this.filePath), { recursive: true })
    const tempPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`
    try {
      await writeFile(tempPath, bytes, { flag: 'wx', mode: 0o600 })
      await rename(tempPath, this.filePath)
    } finally {
      await rm(tempPath, { force: true }).catch(() => undefined)
    }
  }
}
