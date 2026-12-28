import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, rm, rmdir } from 'node:fs/promises'
import { isAbsolute, join, parse, resolve } from 'node:path'

const PROJECT_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const MISSION_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const HASH = /^[a-f0-9]{64}$/
const JOB_ID = /^job-[0-9a-f-]{36}$/i
const JOB_STATUSES = new Set(['queued','running','iteration_completed','retry_wait','awaiting_acceptance','completed','failed','failed_safe','cancelled','deadline_exceeded','resumed','paused','cancelling','superseded'])
const MAX_OPERATIONS = 10_000
const MAX_FILE_BYTES = 2 * 1024 * 1024
// Sessions in the desktop main process may share the same project ledger.
const fileQueues = new Map<string, Promise<void>>()

/** Validate the durable receipt before authorizing any native resume. */
export function assertResumableMissionIntent(intent:Dz23MissionIntent|null,jobId:string):asserts intent is Dz23MissionIntent {
  if (!intent || intent.phase!=='admitted' || intent.job_id!==jobId || intent.resume_pending) {
    throw new Error('Mission resume receipt is missing, changed or unresolved; reconciliation required')
  }
}

export interface Dz23MissionIntent {
  project_id: string
  mission_id: string
  original_key_sha256?: string
  idempotency_key_sha256: string
  phase: 'pending' | 'admitted'
  created_at: string
  updated_at: string
  job_id?: string
  job_status?: string
  resume_pending?: true
  root_job_id?: string
  previous_job_id?: string
  resume_generation?: number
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
        || (item.original_key_sha256 !== undefined && (typeof item.original_key_sha256 !== 'string' || !HASH.test(item.original_key_sha256)))
        || !['pending', 'admitted'].includes(String(item.phase)) || !validTimestamp(item.created_at) || !validTimestamp(item.updated_at)
        || (item.job_id !== undefined && (typeof item.job_id !== 'string' || !JOB_ID.test(item.job_id)))
        || (item.job_status !== undefined && (typeof item.job_status !== 'string' || !JOB_STATUSES.has(item.job_status)))) {
      throw new Error('DZ23 mission intent record is invalid')
    }
    if (item.phase === 'admitted' && (typeof item.job_id !== 'string' || typeof item.job_status !== 'string')) {
      throw new Error('DZ23 admitted mission intent lacks its job receipt')
    }
    if (item.resume_pending !== undefined && (item.resume_pending !== true || item.phase !== 'admitted')) throw new Error('DZ23 mission resume intent is invalid')
    const hasLineage = item.root_job_id !== undefined || item.previous_job_id !== undefined || item.resume_generation !== undefined
    if (hasLineage && (item.phase !== 'admitted' || typeof item.root_job_id !== 'string' || !JOB_ID.test(item.root_job_id) ||
        typeof item.previous_job_id !== 'string' || !JOB_ID.test(item.previous_job_id) ||
        !Number.isSafeInteger(item.resume_generation) || Number(item.resume_generation) < 1 || Number(item.resume_generation) > 100 ||
        item.job_id === item.previous_job_id)) throw new Error('DZ23 mission resume lineage is invalid')
    if (item.phase === 'pending' && (item.job_id !== undefined || item.job_status !== undefined)) {
      throw new Error('DZ23 pending mission intent contains an unconfirmed job receipt')
    }
    return {project_id: projectId, mission_id: item.mission_id, idempotency_key_sha256: item.idempotency_key_sha256,
      ...(typeof item.original_key_sha256 === 'string' ? {original_key_sha256:item.original_key_sha256} : {}),
      phase: item.phase as Dz23MissionIntent['phase'], created_at: item.created_at, updated_at: item.updated_at,
      ...(typeof item.job_id === 'string' ? {job_id: item.job_id} : {}),
      ...(typeof item.job_status === 'string' ? {job_status: item.job_status} : {}),
      ...(hasLineage ? {root_job_id:item.root_job_id as string,previous_job_id:item.previous_job_id as string,
        resume_generation:item.resume_generation as number} : {}),
      ...(item.resume_pending === true ? {resume_pending: true as const} : {})}
  })
  const missions = new Set(operations.map(item => item.mission_id))
  const originalKeys = operations.flatMap(item => item.original_key_sha256 ? [item.original_key_sha256] : [])
  // JOB_ID accepts hexadecimal in either case. Compare its identity consistently
  // when recovering persisted receipts and when admitting new ones.
  const jobs = operations.flatMap(item => item.job_id ? [item.job_id.toLowerCase()] : [])
  if (missions.size !== operations.length || new Set(originalKeys).size !== originalKeys.length || new Set(jobs).size !== jobs.length) {
    throw new Error('DZ23 mission intent store contains duplicate operation keys or receipts')
  }
  return {version: 1, project_id: projectId, operations}
}

/** Durable local intent ledger. It stores identifiers and digests only, never prompts or credentials. */
export class Dz23MissionIntentStore {
  private readonly filePath: string

  constructor(private readonly stateDir: string, private readonly projectId: string) {
    if (!PROJECT_ID.test(projectId) || !isAbsolute(stateDir) || resolve(stateDir) === parse(resolve(stateDir)).root) {
      throw new TypeError('invalid project-scoped mission intent store path')
    }
    this.filePath = join(resolve(stateDir), 'parallax-mission-intents.json')
  }

  async prepare(missionId: string, keyHash: string, originalKeyHash?:string): Promise<Dz23MissionIntent> {
    return this.exclusive(async () => {
      this.validateOperation(missionId, keyHash)
      const file = await this.read()
      if (originalKeyHash !== undefined && !HASH.test(originalKeyHash)) throw new TypeError('invalid original key hash')
      const keyOwner=originalKeyHash && file.operations.find(item=>item.original_key_sha256===originalKeyHash)
      if (keyOwner && (keyOwner.mission_id!==missionId || keyOwner.idempotency_key_sha256!==keyHash)) throw new Error('original idempotency key conflict')
      const existing = file.operations.find(item => item.mission_id === missionId && item.idempotency_key_sha256 === keyHash)
      if (existing && existing.original_key_sha256 !== originalKeyHash) throw new Error('original idempotency key conflict')
      if (existing?.phase === 'pending') throw new Error('mission start is already pending; reconcile before retry')
      if (existing) return existing
      if (file.operations.some(item => item.mission_id === missionId && item.phase === 'pending')) {
        throw new Error('another mission start is unresolved for this mission; reconcile before retry')
      }
      if (file.operations.some(item => item.mission_id === missionId)) {
        throw new Error('mission idempotency conflict: reconcile the existing mission before submitting different arguments')
      }
      if (file.operations.length >= MAX_OPERATIONS) throw new Error('DZ23 mission intent store reached its fixed capacity')
      const now = new Date().toISOString()
      const intent: Dz23MissionIntent = {project_id: this.projectId, mission_id: missionId,
        ...(originalKeyHash ? {original_key_sha256:originalKeyHash} : {}),
        idempotency_key_sha256: keyHash, phase: 'pending', created_at: now, updated_at: now}
      await this.write({...file, operations: [...file.operations, intent]})
      return intent
    })
  }

  async getByOriginalKey(hash:string):Promise<Dz23MissionIntent|null> {
    if (!HASH.test(hash)) throw new TypeError('invalid original key hash')
    return this.exclusive(async()=>{
      const matches=(await this.read()).operations.filter(item=>item.original_key_sha256===hash)
      if (matches.length>1) throw new Error('duplicate original idempotency key; reconciliation required')
      return matches[0] ?? null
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
      const prior = file.operations[index]
      if (prior.phase === 'admitted' && prior.job_id?.toLowerCase() !== jobId.toLowerCase()) throw new Error('conflicting mission receipt; reconciliation required')
      if (file.operations.some((item, position) => position !== index && item.job_id?.toLowerCase() === jobId.toLowerCase())) {
        throw new Error('mission job receipt belongs to another mission; reconciliation required')
      }
      const intent: Dz23MissionIntent = {...file.operations[index], phase:'admitted', job_id:jobId, job_status:status, updated_at:new Date().toISOString()}
      const operations = [...file.operations]
      operations[index] = intent
      await this.write({...file, operations})
      return intent
    })
  }

  /** Reserve a resume before dispatch. An uncertain outcome requires reconciliation. */
  async beginResume(missionId: string, keyHash: string, jobId: string): Promise<void> {
    return this.exclusive(async () => {
      this.validateOperation(missionId, keyHash)
      const file = await this.read()
      const index = file.operations.findIndex(item => item.mission_id === missionId && item.idempotency_key_sha256 === keyHash)
      const prior = file.operations[index]
      if (!prior || prior.phase !== 'admitted' || prior.job_id?.toLowerCase() !== jobId.toLowerCase() || prior.resume_pending || (prior.resume_generation ?? 0) >= 100) {
        throw new Error('mission resume is unresolved or its receipt changed; reconciliation required')
      }
      const operations = [...file.operations]
      operations[index] = {...prior, resume_pending:true, updated_at:new Date().toISOString()}
      await this.write({...file, operations})
    })
  }

  async finishResume(missionId: string, keyHash: string, oldJobId: string,
    receipt: {job_id:string; job_status:string} | null): Promise<void> {
    return this.exclusive(async () => {
      this.validateOperation(missionId, keyHash)
      const file = await this.read()
      const index = file.operations.findIndex(item => item.mission_id === missionId && item.idempotency_key_sha256 === keyHash)
      const prior = file.operations[index]
      if (!prior || prior.phase !== 'admitted' || prior.job_id?.toLowerCase() !== oldJobId.toLowerCase() || !prior.resume_pending) {
        throw new Error('mission resume receipt changed; reconciliation required')
      }
      if (receipt && (!JOB_ID.test(receipt.job_id) || [oldJobId,prior.root_job_id,prior.previous_job_id]
          .some(id=>id?.toLowerCase() === receipt.job_id.toLowerCase()) ||
          !JOB_STATUSES.has(receipt.job_status) || file.operations.some(item => item.job_id?.toLowerCase() === receipt.job_id.toLowerCase()))) {
        throw new Error('invalid mission resume receipt; reconciliation required')
      }
      const {resume_pending: _pending, ...rest} = prior
      const operations = [...file.operations]
      operations[index] = {...rest, ...(receipt ? {job_id:receipt.job_id, job_status:receipt.job_status,
        root_job_id:prior.root_job_id ?? prior.job_id, previous_job_id:prior.job_id, resume_generation:(prior.resume_generation ?? 0)+1} : {}),
        updated_at:new Date().toISOString()}
      await this.write({...file, operations})
    })
  }

  private validateOperation(missionId: string, keyHash: string): void {
    if (!MISSION_ID.test(missionId) || !HASH.test(keyHash)) throw new TypeError('invalid mission start intent')
  }

  private async read(): Promise<IntentFile> {
    try {
      const entry = await lstat(this.filePath)
      if (!entry.isFile() || entry.isSymbolicLink() || entry.size > MAX_FILE_BYTES) throw new Error('DZ23 mission intent store exceeds its safe file limit or is not a regular file')
      const handle = await open(this.filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const info = await handle.stat()
        if (!info.isFile() || info.dev !== entry.dev || info.ino !== entry.ino || info.size > MAX_FILE_BYTES) {
          throw new Error('DZ23 mission intent store changed during opening')
        }
        const buffer = Buffer.alloc(MAX_FILE_BYTES + 1)
        let length = 0
        while (length < buffer.length) {
          const {bytesRead} = await handle.read(buffer, length, buffer.length - length, length)
          if (!bytesRead) break
          length += bytesRead
        }
        if (length > MAX_FILE_BYTES) throw new Error('DZ23 mission intent store exceeds its safe file limit')
        return validateFile(JSON.parse(buffer.toString('utf8', 0, length)) as unknown, this.projectId)
      } finally { await handle.close() }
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
    const queueKey = process.platform === 'win32' ? this.filePath.toLowerCase() : this.filePath
    const previous = fileQueues.get(queueKey) ?? Promise.resolve()
    let release!: () => void
    const current = new Promise<void>(resolveQueue => { release = resolveQueue })
    fileQueues.set(queueKey, current)
    await previous
    let locked = false
    const lockPath = `${this.filePath}.lock`
    try {
      await mkdir(this.stateDir, {recursive:true})
      const deadline = Date.now() + 5000
      while (!locked) {
        try { await mkdir(lockPath); locked = true }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          if (Date.now() >= deadline) throw new Error('mission intent ledger is locked; inspect before retry')
          await new Promise(resolveDelay => setTimeout(resolveDelay, 25))
        }
      }
      return await operation()
    } finally {
      try { if (locked) await rmdir(lockPath) }
      finally {
        release()
        if (fileQueues.get(queueKey) === current) fileQueues.delete(queueKey)
      }
    }
  }
}
