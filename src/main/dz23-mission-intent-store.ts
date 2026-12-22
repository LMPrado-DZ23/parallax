import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, parse, resolve } from 'node:path'

const PROJECT_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const MISSION_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const HASH = /^[a-f0-9]{64}$/
const JOB_ID = /^job-[0-9a-f-]{36}$/i
const JOB_STATUSES = new Set(['queued','running','iteration_completed','retry_wait','awaiting_acceptance','completed','failed','failed_safe','cancelled','deadline_exceeded','resumed','paused','cancelling','superseded'])
const MAX_OPERATIONS = 10_000
const MAX_FILE_BYTES = 2 * 1024 * 1024

export interface Dz23MissionIntent {
  project_id: string
  mission_id: string
  idempotency_key_sha256: string
  phase: 'pending' | 'admitted'
  created_at: string
  updated_at: string
  job_id?: string
  job_status?: string
}

interface IntentFile { version: 1; project_id: string; operations: Dz23MissionIntent[] }

function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}

function validateFile(value: unknown, projectId: string): IntentFile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('DZ23 mission intent store is invalid')
  const file = value as Record<string, unknown>
  if (file.version !== 1 || file.project_id !== projectId || !Array.isArray(file.operations) || file.operations.length > MAX_OPERATIONS) {
    throw new Error('DZ23 mission intent store is invalid')
  }
  const operations = file.operations.map((raw): Dz23MissionIntent => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('DZ23 mission intent record is invalid')
    const item = raw as Record<string, unknown>
    if (item.project_id !== projectId || typeof item.mission_id !== 'string' || !MISSION_ID.test(item.mission_id)
        || typeof item.idempotency_key_sha256 !== 'string' || !HASH.test(item.idempotency_key_sha256)
        || !['pending', 'admitted'].includes(String(item.phase)) || !validTimestamp(item.created_at) || !validTimestamp(item.updated_at)
        || (item.job_id !== undefined && (typeof item.job_id !== 'string' || !JOB_ID.test(item.job_id)))
        || (item.job_status !== undefined && (typeof item.job_status !== 'string' || !JOB_STATUSES.has(item.job_status)))) {
      throw new Error('DZ23 mission intent record is invalid')
    }
    if (item.phase === 'admitted' && (typeof item.job_id !== 'string' || typeof item.job_status !== 'string')) {
      throw new Error('DZ23 admitted mission intent lacks its job receipt')
    }
    return {project_id: projectId, mission_id: item.mission_id, idempotency_key_sha256: item.idempotency_key_sha256,
      phase: item.phase as Dz23MissionIntent['phase'], created_at: item.created_at, updated_at: item.updated_at,
      ...(typeof item.job_id === 'string' ? {job_id: item.job_id} : {}),
      ...(typeof item.job_status === 'string' ? {job_status: item.job_status} : {})}
  })
  const unique = new Set(operations.map(item => `${item.mission_id}:${item.idempotency_key_sha256}`))
  if (unique.size !== operations.length) throw new Error('DZ23 mission intent store contains duplicate operation keys')
  return {version: 1, project_id: projectId, operations}
}

/** Durable local intent ledger. It stores identifiers and digests only, never prompts or credentials. */
export class Dz23MissionIntentStore {
  private queue: Promise<void> = Promise.resolve()
  private readonly filePath: string

  constructor(private readonly stateDir: string, private readonly projectId: string) {
    if (!PROJECT_ID.test(projectId) || !isAbsolute(stateDir) || resolve(stateDir) === parse(resolve(stateDir)).root) {
      throw new TypeError('invalid project-scoped mission intent store path')
    }
    this.filePath = join(resolve(stateDir), 'parallax-mission-intents.json')
  }

  async prepare(missionId: string, keyHash: string): Promise<Dz23MissionIntent> {
    return this.exclusive(async () => {
      this.validateOperation(missionId, keyHash)
      const file = await this.read()
      const existing = file.operations.find(item => item.mission_id === missionId && item.idempotency_key_sha256 === keyHash)
      if (existing) return existing
      if (file.operations.some(item => item.mission_id === missionId && item.phase === 'pending')) {
        throw new Error('another mission start is unresolved for this mission; reconcile it before submitting different arguments')
      }
      if (file.operations.length >= MAX_OPERATIONS) throw new Error('DZ23 mission intent store reached its fixed capacity')
      const now = new Date().toISOString()
      const intent: Dz23MissionIntent = {project_id: this.projectId, mission_id: missionId,
        idempotency_key_sha256: keyHash, phase: 'pending', created_at: now, updated_at: now}
      await this.write({...file, operations: [...file.operations, intent]})
      return intent
    })
  }

  async pending(): Promise<Dz23MissionIntent[]> {
    return this.exclusive(async () => (await this.read()).operations.filter(item => item.phase === 'pending'))
  }

  async get(missionId: string, keyHash?: string): Promise<Dz23MissionIntent | null> {
    return this.exclusive(async () => {
      if (!MISSION_ID.test(missionId)) throw new TypeError('invalid mission id')
      const operations = (await this.read()).operations.filter(item => item.mission_id === missionId &&
        (keyHash === undefined || item.idempotency_key_sha256 === keyHash))
      if (operations.length > 1) throw new Error('mission has multiple durable operation records; operator reconciliation is required')
      return operations[0] ?? null
    })
  }

  async admit(missionId: string, keyHash: string, jobId: string, status: string): Promise<Dz23MissionIntent> {
    return this.exclusive(async () => {
      this.validateOperation(missionId, keyHash)
      if (!JOB_ID.test(jobId) || !JOB_STATUSES.has(status)) throw new TypeError('invalid mission job receipt')
      const file = await this.read()
      const index = file.operations.findIndex(item => item.mission_id === missionId && item.idempotency_key_sha256 === keyHash)
      if (index < 0) throw new Error('mission start intent must be durable before accepting its receipt')
      const intent: Dz23MissionIntent = {...file.operations[index], phase:'admitted', job_id:jobId, job_status:status, updated_at:new Date().toISOString()}
      const operations = [...file.operations]
      operations[index] = intent
      await this.write({...file, operations})
      return intent
    })
  }

  private validateOperation(missionId: string, keyHash: string): void {
    if (!MISSION_ID.test(missionId) || !HASH.test(keyHash)) throw new TypeError('invalid mission start intent')
  }

  private async read(): Promise<IntentFile> {
    try {
      const info = await stat(this.filePath)
      if (!info.isFile() || info.size > MAX_FILE_BYTES) throw new Error('DZ23 mission intent store exceeds its safe file limit')
      return validateFile(JSON.parse(await readFile(this.filePath, 'utf8')) as unknown, this.projectId)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {version:1, project_id:this.projectId, operations:[]}
      throw error
    }
  }

  private async write(file: IntentFile): Promise<void> {
    const serialized = `${JSON.stringify(file, null, 2)}\n`
    if (Buffer.byteLength(serialized) > MAX_FILE_BYTES) throw new Error('DZ23 mission intent store exceeds its safe file limit')
    await mkdir(this.stateDir, {recursive:true})
    const tempPath = `${this.filePath}.tmp-${process.pid}-${randomUUID()}`
    const handle = await open(tempPath, 'wx', 0o600)
    try {
      await handle.writeFile(serialized, 'utf8')
      await handle.sync()
    } catch (error) {
      await handle.close().catch(() => undefined)
      await rm(tempPath, {force:true}).catch(() => undefined)
      throw error
    }
    await handle.close()
    try { await rename(tempPath, this.filePath) }
    catch (error) { await rm(tempPath, {force:true}).catch(() => undefined); throw error }
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue
    let release!: () => void
    this.queue = new Promise<void>(resolveQueue => { release = resolveQueue })
    await previous
    try { return await operation() } finally { release() }
  }
}
