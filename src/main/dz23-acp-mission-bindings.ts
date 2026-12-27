import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const MAX_BINDINGS = 512
const MAX_BYTES = 256 * 1024
const ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const PROFILE_ID = /^parallax-acp-[a-f0-9]{32}$/

export interface Dz23AcpMissionBinding {
  project_id: string
  mission_id: string
  executor_profile_id: string
  executor_escalation_profile_id?: string
  reviewer_profile_id: string
  routing_mode?: 'manual' | 'adaptive'
  routing_decision_sha256?: string
  routing_metadata_sha256?: string
  created_at: string
}

function validateBinding(value: unknown): Dz23AcpMissionBinding {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('ACP mission binding is invalid; preserved without overwrite')
  }
  const item = value as Record<string, unknown>
  const keys = Object.keys(item).sort()
  const legacyKeys='created_at,executor_profile_id,mission_id,project_id,reviewer_profile_id'
  const manualKeys='created_at,executor_profile_id,mission_id,project_id,reviewer_profile_id,routing_mode'
  const currentKeys='created_at,executor_profile_id,mission_id,project_id,reviewer_profile_id,routing_decision_sha256,routing_mode'
  const escalationKeys='created_at,executor_escalation_profile_id,executor_profile_id,mission_id,project_id,reviewer_profile_id,routing_decision_sha256,routing_mode'
  const metadataKeys='created_at,executor_profile_id,mission_id,project_id,reviewer_profile_id,routing_decision_sha256,routing_metadata_sha256,routing_mode'
  const escalationMetadataKeys='created_at,executor_escalation_profile_id,executor_profile_id,mission_id,project_id,reviewer_profile_id,routing_decision_sha256,routing_metadata_sha256,routing_mode'
  const routingMode=item.routing_mode === undefined ? 'manual' : item.routing_mode
  if ((![legacyKeys,manualKeys,currentKeys,escalationKeys,metadataKeys,escalationMetadataKeys].includes(keys.join(','))) ||
      typeof item.project_id !== 'string' || !ID.test(item.project_id) ||
      typeof item.mission_id !== 'string' || !ID.test(item.mission_id) ||
      typeof item.executor_profile_id !== 'string' || !PROFILE_ID.test(item.executor_profile_id) ||
      typeof item.reviewer_profile_id !== 'string' || !PROFILE_ID.test(item.reviewer_profile_id) ||
      item.executor_profile_id === item.reviewer_profile_id ||
      (item.executor_escalation_profile_id !== undefined && (typeof item.executor_escalation_profile_id !== 'string' ||
        !PROFILE_ID.test(item.executor_escalation_profile_id) || item.executor_escalation_profile_id === item.executor_profile_id ||
        item.executor_escalation_profile_id === item.reviewer_profile_id || routingMode !== 'adaptive')) ||
      (routingMode !== 'manual' && routingMode !== 'adaptive') ||
      (routingMode === 'adaptive' && (typeof item.routing_decision_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.routing_decision_sha256))) ||
      (routingMode === 'manual' && item.routing_decision_sha256 !== undefined) ||
      (item.routing_metadata_sha256!==undefined&&(routingMode!=='adaptive'||typeof item.routing_metadata_sha256!=='string'||!/^[a-f0-9]{64}$/.test(item.routing_metadata_sha256))) ||
      typeof item.created_at !== 'string' || !Number.isFinite(Date.parse(item.created_at)) ||
      new Date(item.created_at).toISOString() !== item.created_at) {
    throw new Error('ACP mission binding is invalid; preserved without overwrite')
  }
  return { project_id: item.project_id, mission_id: item.mission_id,
    executor_profile_id: item.executor_profile_id, reviewer_profile_id: item.reviewer_profile_id,
    ...(typeof item.executor_escalation_profile_id === 'string' ? {executor_escalation_profile_id:item.executor_escalation_profile_id} : {}),
    ...(item.routing_mode === undefined ? {} : {routing_mode:routingMode}),
    ...(typeof item.routing_decision_sha256 === 'string' ? {routing_decision_sha256:item.routing_decision_sha256} : {}),
    ...(typeof item.routing_metadata_sha256 === 'string' ? {routing_metadata_sha256:item.routing_metadata_sha256} : {}),
    created_at: item.created_at }
}

const bindingQueues = new Map<string, Promise<unknown>>()

export class Dz23AcpMissionBindings {
  constructor(private readonly filePath: string) {}

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? resolve(this.filePath).toLowerCase() : resolve(this.filePath)
    const next = (bindingQueues.get(key) ?? Promise.resolve()).then(async () => {
      await mkdir(dirname(this.filePath), {recursive:true})
      const lock = `${this.filePath}.lock`
      const deadline = Date.now() + 5000
      for (;;) {
        try { await mkdir(lock); break }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          if (Date.now() >= deadline) throw new Error('ACP binding store is locked; inspect before retry')
          await new Promise(resolveDelay => setTimeout(resolveDelay, 25))
        }
      }
      try { return await fn() } finally { await rmdir(lock) }
    })
    const tail = next.catch(() => undefined)
    bindingQueues.set(key, tail)
    void tail.then(() => { if (bindingQueues.get(key) === tail) bindingQueues.delete(key) })
    return next
  }

  private async load(): Promise<Dz23AcpMissionBinding[]> {
    let bytes: Buffer
    try {
      const entry = await lstat(this.filePath)
      if (!entry.isFile() || entry.isSymbolicLink() || entry.size > MAX_BYTES) {
        throw new Error('ACP mission binding store is not a bounded regular file; preserved without overwrite')
      }
      const handle = await open(this.filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const info = await handle.stat()
        if (!info.isFile() || info.dev !== entry.dev || info.ino !== entry.ino || info.size > MAX_BYTES) {
          throw new Error('ACP mission binding store changed while opening; preserved without overwrite')
        }
        const buffer = Buffer.alloc(MAX_BYTES + 1)
        let length = 0
        while (length < buffer.length) {
          const {bytesRead} = await handle.read(buffer, length, buffer.length - length, length)
          if (!bytesRead) break
          length += bytesRead
        }
        bytes = buffer.subarray(0, length)
      } finally { await handle.close() }
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    if (bytes.byteLength > MAX_BYTES) throw new Error('ACP mission binding store exceeds size limit; preserved without overwrite')
    let document: unknown
    try { document = JSON.parse(bytes.toString('utf8')) }
    catch { throw new Error('ACP mission binding store is corrupt; preserved without overwrite') }
    if (!document || typeof document !== 'object' || Array.isArray(document) || Object.getPrototypeOf(document) !== Object.prototype) {
      throw new Error('ACP mission binding store is invalid; preserved without overwrite')
    }
    const root = document as Record<string, unknown>
    const version = root.version
    if (Object.keys(root).sort().join(',') !== 'bindings,version' || typeof version !== 'number' || ![1,2,3].includes(version) ||
        !Array.isArray(root.bindings) || root.bindings.length > MAX_BINDINGS) {
      throw new Error('ACP mission binding store is invalid; preserved without overwrite')
    }
    const bindings = root.bindings.map(validateBinding)
    if (version === 1 && bindings.some(item => item.routing_mode === 'adaptive' || item.routing_decision_sha256)) {
      throw new Error('ACP legacy binding store contains unsupported routing evidence; preserved without overwrite')
    }
    if (version < 3 && bindings.some(item => item.executor_escalation_profile_id)) {
      throw new Error('ACP legacy binding store contains unsupported escalation evidence; preserved without overwrite')
    }
    if (new Set(bindings.map(item => `${item.project_id}\0${item.mission_id}`)).size !== bindings.length) {
      throw new Error('ACP mission binding store contains duplicate mission keys; preserved without overwrite')
    }
    return bindings
  }

  private async save(bindings: Dz23AcpMissionBinding[]): Promise<void> {
    if (bindings.length > MAX_BINDINGS) throw new Error('ACP mission binding limit reached')
    const bytes = Buffer.from(`${JSON.stringify({ version: 3, bindings })}\n`)
    if (bytes.byteLength > MAX_BYTES) throw new Error('ACP mission binding store exceeds size limit')
    await mkdir(dirname(this.filePath), { recursive: true })
    const temporary = join(dirname(this.filePath), `.${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 })
      await rename(temporary, this.filePath)
    } finally { await rm(temporary, { force: true }) }
  }

  async get(projectId: string, missionId: string): Promise<Dz23AcpMissionBinding | undefined> {
    if (!ID.test(projectId) || !ID.test(missionId)) throw new TypeError('invalid ACP mission binding lookup')
    return this.exclusive(async () => (await this.load()).find(item => item.project_id === projectId && item.mission_id === missionId))
  }

  async add(value: Omit<Dz23AcpMissionBinding, 'created_at'> & { created_at?: string }): Promise<Dz23AcpMissionBinding> {
    const binding = validateBinding({ ...value, created_at: value.created_at ?? new Date().toISOString() })
    return this.exclusive(async () => {
      const bindings = await this.load()
      if (bindings.some(item => item.project_id === binding.project_id && item.mission_id === binding.mission_id)) {
        throw new Error('ACP mission binding already exists')
      }
      const next = [...bindings, binding]
      await this.save(next)
      return binding
    })
  }

  async remove(projectId: string, missionId: string): Promise<boolean> {
    if (!ID.test(projectId) || !ID.test(missionId)) throw new TypeError('invalid ACP mission binding removal')
    return this.exclusive(async () => {
      const bindings = await this.load()
      const next = bindings.filter(item => item.project_id !== projectId || item.mission_id !== missionId)
      if (next.length === bindings.length) return false
      await this.save(next)
      return true
    })
  }

  async referencesProfile(profileId: string): Promise<boolean> {
    if (!PROFILE_ID.test(profileId)) throw new TypeError('invalid ACP profile ID')
    return this.exclusive(async () => (await this.load()).some(item =>
      item.executor_profile_id === profileId || item.executor_escalation_profile_id === profileId || item.reviewer_profile_id === profileId))
  }
}
