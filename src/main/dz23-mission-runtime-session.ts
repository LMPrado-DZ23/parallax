import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { missionReviewAncestors } from '../shared/mission-review-ancestors'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createHash, randomBytes } from 'node:crypto'
import { isAbsolute, parse, resolve } from 'node:path'
import { dz23RuntimeEnvironment, resolveDz23Node, type Dz23AcpMissionRuntimeConfig, type Dz23MissionBudget, type Dz23ProviderGatewayEnvironment } from './dz23-runtime'
import { readParallaxMissionJobReceipts } from './dz23-mcp'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'
import { createDesktopNativeSessionBinding } from './dz23-native-session-binding'
import type { Dz23PersistedJobStatus } from '../shared/bridge'
import type { Dz23MemoryErasurePreview, Dz23MemoryErasureReceipt } from './dz23-memory-erasure'

const ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const TERMINAL = new Set(['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'resumed', 'superseded'])
const JOB_STATUSES = new Set(['queued', 'running', 'iteration_completed', 'retry_wait', 'awaiting_acceptance', 'completed', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'resumed', 'paused', 'cancelling', 'superseded'])
type MissionArgs = { project_id: string; mission_id?: string; goal: string; max_iterations?: number; plan?: { nodes: Array<Record<string, unknown>> }; [key: string]: unknown }
/** Select one active receipt, optionally requiring the durable job identity. */
export function selectRecoveredMissionReceipt<T extends {job_id:string;status:string}>(receipts:readonly T[],expectedJobId?:string):T {
  const active=receipts.filter(receipt=>['queued','running','retry_wait','paused'].includes(receipt.status))
  if (active.length!==1) throw new Error('Persisted mission does not have exactly one unambiguous cancellable job')
  if (expectedJobId!==undefined && active[0].job_id.toLowerCase()!==expectedJobId.toLowerCase()) {
    throw new Error('Recovered mission job differs from the durable receipt')
  }
  return active[0]
}

type Job = { project_id: string; mission_id: string; lease_token: string; status: string; ownedBySession: boolean; recoveredLocally?: boolean }
type CloseResult = {cleanupConfirmed: boolean; unresolvedMissionIds: string[]}
export type MissionStartReconciliation = {missionId: string; outcome: 'admitted' | 'unknown'; evidence: 'exact_idempotency_receipt' | 'persisted_job_records' | 'persisted_job_records_history_truncated' | 'mission_not_found' | 'mission_found_without_job_receipts' | 'history_truncated' | 'read_failed' | 'duplicate_idempotency_receipts'; jobs: Array<{job_id: string; status: Dz23PersistedJobStatus}>}

export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item as Record<string, unknown>).sort().map(key => [key, (item as Record<string, unknown>)[key]])) : item)
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export function missionStartIntentHash(mission: MissionArgs, binding?: string, swarmMaxCalls?: number): string {
  const key = `parallax-${sha256(stableJson(swarmMaxCalls !== undefined ? [mission, binding, swarmMaxCalls] : binding ? [mission, binding] : mission))}`
  return sha256(key)
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs) })])
  } finally { if (timer) clearTimeout(timer) }
}

export interface Dz23MissionRuntimeSessionOptions {
  projectId: string; stateDir: string; env?: NodeJS.ProcessEnv; runtimeRoot?: string; timeoutMs?: number
  providerGateway?: Dz23ProviderGatewayEnvironment; missionBudget?: Dz23MissionBudget
  missionMaxCalls?: number
  /** Main-process opt-in after native swarm consent and budget validation. */
  allowNativeSwarm?: boolean
  /** Main-process-resolved roots of the registered project(s) this session may inspect. */
  workspaceRoots?: readonly string[]
  /** Main-process-owned CLI profiles and task binding. Never sourced from renderer command data. */
  acpMission?: Dz23AcpMissionRuntimeConfig
  /** Optional pre-bound mission ID used only for main-process recovery sessions. */
  localMissionControlMissionId?: string
}

/** Main-process-only, single-project owner for a persistent DZ23 stdio runtime. */
export class Dz23MissionRuntimeSession {
  private transport?: StdioClientTransport
  private client?: Client
  private starting?: Promise<void>
  private queue: Promise<void> = Promise.resolve()
  private closed = false
  private cleanupUnconfirmed = false
  private readonly jobs = new Map<string, Job>()
  private readonly uncertainStarts = new Map<string, string>()
  private readonly env: NodeJS.ProcessEnv
  private readonly timeoutMs: number
  private readonly runtimeRoot: string
  private readonly intentStore: Dz23MissionIntentStore
  private readonly localMissionControlCapability = randomBytes(32).toString('hex')
  private localMissionControlMissionId?: string
  private nativeBoundMissionId?: string
  private readonly nativeBootstrapCapability = randomBytes(32).toString('hex')

  constructor(private readonly options: Dz23MissionRuntimeSessionOptions) {
    if (!ID.test(options.projectId) || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) throw new TypeError('invalid bound project or state directory')
    this.env = options.env ?? process.env
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.runtimeRoot = resolve(options.runtimeRoot ?? resolve(__dirname, '../../integrations/agents-runtime'))
    this.localMissionControlMissionId = options.localMissionControlMissionId
    if (this.localMissionControlMissionId !== undefined && !ID.test(this.localMissionControlMissionId)) throw new TypeError('invalid local mission control binding')
    if (Boolean(options.providerGateway) !== Boolean(options.missionBudget)) throw new TypeError('mission provider gateway and budget must be configured together')
    // Validate every capability at composition time. In particular, workspace roots
    // must come from the main process after resolving a registered project ID.
    dz23RuntimeEnvironment(this.env, resolve(options.stateDir), false, options.providerGateway, undefined,
      options.missionBudget, options.workspaceRoots, options.acpMission,
      this.localMissionControlMissionId ? {projectId:options.projectId,missionId:this.localMissionControlMissionId,ownerCapability:this.localMissionControlCapability} : undefined)
    if (options.acpMission && options.acpMission.projectId !== options.projectId) throw new TypeError('ACP mission profile catalog must be bound to the session project')
    this.intentStore = new Dz23MissionIntentStore(resolve(options.stateDir), options.projectId)
  }

  async startMission(args: MissionArgs, authorizeStart: (args: MissionArgs) => boolean, binding?: string, originalKeyHash?:string): Promise<{job_id: string; project_id: string; mission_id: string; status: string}> {
    return this.exclusive(async () => {
      if (this.closed) throw new Error('mission runtime session is closed')
      const mission = structuredClone(args)
      this.validate(mission)
      if (this.localMissionControlMissionId && this.localMissionControlMissionId !== mission.mission_id) throw new Error('mission runtime session is bound to a different local-control mission')
      const idempotencyKey = `parallax-${sha256(stableJson(!mission.plan ? [mission, binding, this.options.missionMaxCalls] : binding ? [mission, binding] : mission))}`
      mission.idempotency_key = idempotencyKey
      const idempotencyHash = sha256(idempotencyKey)
      if (typeof authorizeStart !== 'function' || authorizeStart(structuredClone(mission)) !== true) throw new Error('mission start is not authorized')
      this.localMissionControlMissionId = mission.mission_id
      await this.ensureStarted()
      await this.bindNativeMissionSession()
      const intent = await this.intentStore.prepare(mission.mission_id!, idempotencyHash, originalKeyHash)
      if (intent.phase === 'admitted' && intent.job_id && intent.job_status) {
        this.jobs.set(intent.job_id, {project_id:this.options.projectId,mission_id:mission.mission_id!,
          lease_token:'',status:intent.job_status,ownedBySession:false})
        return {project_id:this.options.projectId,mission_id:mission.mission_id!,job_id:intent.job_id,status:intent.job_status}
      }
      let response: unknown
      try { response = await this.call('mission_start', {...mission,
        ...(this.options.missionMaxCalls !== undefined ? {max_calls:this.options.missionMaxCalls} : {})}) }
      catch (cause) { throw this.markStartUncertain(mission.mission_id!, idempotencyHash, cause) }
      const value = response as Record<string, unknown>
      const leaseTokenValid = typeof value?.lease_token === 'string' && value.lease_token.length >= 16 && value.lease_token.length <= 512
      const persistedReplay = value?.replayed === true || value?.persisted === true
      if (!value || typeof value !== 'object' || value.project_id !== this.options.projectId || value.mission_id !== mission.mission_id
          || typeof value.job_id !== 'string' || !/^job-[0-9a-f-]{36}$/i.test(value.job_id)
          || (!leaseTokenValid && !persistedReplay)
          || typeof value.status !== 'string' || !JOB_STATUSES.has(value.status)) {
        throw this.markStartUncertain(mission.mission_id!, idempotencyHash, new Error('DZ23 returned an invalid or out-of-scope mission_start receipt'))
      }
      const job: Job = { project_id: value.project_id as string, mission_id: value.mission_id as string,
        lease_token: leaseTokenValid ? value.lease_token as string : '', status: String(value.status ?? 'queued'), ownedBySession: !persistedReplay }
      try { await this.intentStore.admit(job.mission_id, idempotencyHash, String(value.job_id), job.status) }
      catch (cause) { throw this.markStartUncertain(job.mission_id, idempotencyHash, cause) }
      this.jobs.set(value.job_id, job)
      return {project_id: job.project_id, mission_id: job.mission_id, job_id: value.job_id, status: job.status}
    })
  }

  async status(jobId: string): Promise<Record<string, unknown>> {
    return this.exclusive(async () => {
      const job = this.requireJob(jobId)
      await this.ensureStarted()
      const result = await this.readJobStatus(jobId, job)
      job.status = result.status
      return this.withoutLease(result)
    })
  }

  async previewMemoryErasure(): Promise<Dz23MemoryErasurePreview> {
    return this.exclusive(async () => {
      if (this.closed) throw new Error('mission runtime session is closed')
      await this.ensureStarted()
      const result = await this.call('memory_erase_preview',{project_id:this.options.projectId}) as Record<string,unknown>
      if (result.scope !== 'project' || typeof result.challenge !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(result.challenge)
          || result.expires_in_seconds !== 300 || !Number.isSafeInteger(result.missions_checked) || Number(result.missions_checked) < 0
          || !Number.isSafeInteger(result.live_leases) || Number(result.live_leases) < 0
          || !Number.isSafeInteger(result.active_jobs) || Number(result.active_jobs) < 0
          || typeof result.orphaned_active_state !== 'boolean' || typeof result.blocked !== 'boolean'
          || typeof result.automatic_backups !== 'string' || result.automatic_backups.length > 256
          || result.external_manual_backups !== 'NOT_VERIFIED') throw new Error('DZ23 returned an invalid project memory erasure preview')
      return result as unknown as Dz23MemoryErasurePreview
    })
  }

  async confirmMemoryErasure(challenge: string): Promise<Dz23MemoryErasureReceipt> {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(challenge)) throw new TypeError('Invalid project memory erasure challenge')
    return this.exclusive(async () => {
      if (this.closed) throw new Error('mission runtime session is closed')
      await this.ensureStarted()
      const result = await this.call('memory_erase_confirm',{project_id:this.options.projectId,challenge}) as Record<string,unknown>
      if (result.erased !== true || result.scope !== 'project') throw new Error('Project memory erasure returned an invalid receipt; do not retry until runtime recovery is checked')
      return result as unknown as Dz23MemoryErasureReceipt
    })
  }

  async exportHandoff(missionId: string): Promise<{project_id: string; mission_id: string; markdown: string}> {
    if (!ID.test(missionId)) throw new TypeError('invalid mission handoff request')
    return this.exclusive(async () => {
      if (this.closed) throw new Error('mission runtime session is closed')
      await this.ensureStarted()
      const value = await this.call('handoff_export', {project_id: this.options.projectId, mission_id: missionId}) as Record<string, unknown>
      if (value.project_id !== this.options.projectId || value.mission_id !== missionId
          || typeof value.markdown !== 'string' || !value.markdown.trim() || value.markdown.length > 64_000) {
        throw new Error('DZ23 returned an invalid or out-of-scope mission handoff')
      }
      return {project_id: this.options.projectId, mission_id: missionId, markdown: value.markdown}
    })
  }

  async cancel(jobId: string): Promise<Record<string, unknown>> {
    return this.exclusive(async () => {
      const job = this.requireJob(jobId)
      await this.ensureStarted()
      const before = await this.readJobStatus(jobId, job)
      job.status = before.status
      if (TERMINAL.has(job.status)) return this.withoutLease(before)
      // Pausing releases the runtime's internal fence. Its start token is
      // therefore stale. Use the separately authorized, mission-bound local
      // control route, which acquires a fresh fence before persisting.
      const localControl = !job.ownedBySession || job.status === 'paused'
      let result: Record<string, unknown>
      try {
        result = !localControl
          ? await this.call('mission_cancel', {job_id: jobId, ...(job.lease_token ? {lease_token: job.lease_token} : {})}) as Record<string, unknown>
          : await this.call('mission_cancel_local', {project_id:job.project_id,mission_id:job.mission_id,owner_capability:this.localMissionControlCapability}) as Record<string, unknown>
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'mission_lease_lost') throw error
        const after = await this.readJobStatus(jobId, job)
        job.status = after.status
        if (!TERMINAL.has(job.status)) throw error
        return this.withoutLease(after)
      }
      // Live cancellation returns a job handle and status. The local-control
      // route additionally binds its receipt to the project and mission.
      if (!result || typeof result !== 'object' || Array.isArray(result) || result.job_id !== jobId
          || typeof result.status !== 'string' || !JOB_STATUSES.has(result.status)) {
        throw new Error('DZ23 returned an invalid mission_cancel receipt; reconcile the job before retrying')
      }
      if (localControl) this.checkScope(result, job)
      job.status = result.status
      return {job_id:jobId, status:result.status}
    })
  }

  /** Request a pause for the exact in-process job owned by this app session. */
  async pause(jobId: string): Promise<Record<string, unknown>> {
    return this.exclusive(async () => {
      const job = this.requireJob(jobId)
      if (!job.ownedBySession) throw new Error('mission pause is limited to a job owned by this live Parallax session')
      await this.ensureStarted()
      const before = await this.readJobStatus(jobId, job)
      job.status = before.status
      if (!['queued','running'].includes(job.status)) return this.withoutLease(before)
      const result = await this.call('mission_pause',{job_id:jobId}) as Record<string,unknown>
      if (!result || typeof result !== 'object' || Array.isArray(result) || result.job_id !== jobId
          || typeof result.status !== 'string' || !JOB_STATUSES.has(result.status) || typeof result.pause_requested !== 'boolean') {
        throw new Error('DZ23 returned an invalid mission_pause receipt')
      }
      job.status = result.status
      return {job_id:jobId, status:result.status, pause_requested:result.pause_requested}
    })
  }

  /** Resume a paused job as a new job ID; caller must obtain native cost/action consent first. */
  async resume(jobId: string): Promise<{job_id:string;project_id:string;mission_id:string;status:string}> {
    if (this.options.allowNativeSwarm) throw new Error('Limited native swarm resume is unsupported; reconcile the original job')
    return this.exclusive(async () => {
      const job = this.requireJob(jobId)
      const recoveredLocalJob = !job.ownedBySession && job.recoveredLocally === true && this.localMissionControlMissionId === job.mission_id
      if (!job.ownedBySession && !recoveredLocalJob) throw new Error('mission resume is limited to a live or explicitly recovered project-bound Parallax job')
      await this.ensureStarted()
      const before = await this.readJobStatus(jobId, job)
      job.status = before.status
      if (job.status !== 'paused') throw new Error('only a paused mission job can be resumed')
      // Do not forward this session's internal fence token as an external lease token.
      // The runtime must create a fresh internal fence for durable queue recovery.
      const result = await this.call('mission_resume',{job_id:jobId}) as Record<string,unknown>
      const validLease = result && typeof result.lease_token === 'string' && result.lease_token.length >= 16 && result.lease_token.length <= 512
      if (!result || typeof result !== 'object' || Array.isArray(result) || result.project_id !== job.project_id || result.mission_id !== job.mission_id || typeof result.job_id !== 'string'
          || !/^job-[0-9a-f-]{36}$/i.test(result.job_id) || result.job_id === jobId || !validLease
          || typeof result.status !== 'string' || !JOB_STATUSES.has(result.status)) {
        throw new Error('DZ23 returned an invalid or out-of-scope mission_resume receipt')
      }
      job.status = 'resumed'
      this.jobs.set(result.job_id,{project_id:job.project_id,mission_id:job.mission_id,lease_token:result.lease_token as string,
        status:result.status,ownedBySession:true})
      return {job_id:result.job_id,project_id:job.project_id,mission_id:job.mission_id,status:result.status}
    })
  }

  /** Recover only the exact desktop-authorized intent, never by starting a new mission. */
  async resumePersisted(jobId:string, args:MissionArgs, binding:string, maxCalls:number): Promise<{job_id:string;project_id:string;mission_id:string;status:string}> {
    if (!args.plan) throw new Error('Limited native swarm resume is unsupported; reconcile the original job')
    return this.exclusive(async () => {
      if (this.closed || !this.options.providerGateway || !this.options.missionBudget ||
          !Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 100 ||
          this.options.missionMaxCalls !== maxCalls) throw new Error('Provider recovery is not configured')
      const mission=structuredClone(args)
      this.validate(mission)
      const keyHash=missionStartIntentHash(mission,binding)
      const intent=await this.intentStore.get(mission.mission_id!)
      if (!intent || intent.phase!=='admitted' || !intent.resume_pending || intent.job_id!==jobId ||
          intent.idempotency_key_sha256!==keyHash) throw new Error('Persisted mission recovery identity does not match')
      this.localMissionControlMissionId=mission.mission_id
      await this.ensureStarted()
      await this.bindNativeMissionSession()
      const scope:Job={project_id:this.options.projectId,mission_id:mission.mission_id!,lease_token:'',status:'paused',ownedBySession:false}
      const before=await this.readJobStatus(jobId,scope)
      if (before.status!=='paused' || before.persisted!==true) throw new Error('Only a persisted paused job can be recovered')
      const result=await this.call('mission_resume',{job_id:jobId,project_id:scope.project_id,mission_id:scope.mission_id,
        idempotency_key_sha256:keyHash,max_calls:maxCalls}) as Record<string,unknown>
      if (result.project_id!==scope.project_id || result.mission_id!==scope.mission_id || typeof result.job_id!=='string' ||
          !/^job-[0-9a-f-]{36}$/i.test(result.job_id) || result.job_id===jobId ||
          typeof result.lease_token!=='string' || result.lease_token.length<16 || result.lease_token.length>512 ||
          typeof result.status!=='string' || !JOB_STATUSES.has(result.status)) {
        throw new Error('Invalid persisted mission resume receipt; reconciliation required')
      }
      this.jobs.set(result.job_id,{...scope,lease_token:result.lease_token,status:result.status,ownedBySession:true})
      return {job_id:result.job_id,project_id:scope.project_id,mission_id:scope.mission_id,status:result.status}
    })
  }

  async discardStagedProposals(missionId: string, expectedDigest: string): Promise<{discarded: boolean; replayed: boolean; proposal_digest: string; files: string[]}> {
    if (!ID.test(missionId) || !/^[a-f0-9]{64}$/.test(expectedDigest)) throw new TypeError('invalid staged proposal discard request')
    return this.exclusive(async () => {
      if (this.closed) throw new Error('mission runtime session is closed')
      await this.ensureStarted()
      const result = await this.call('mission_staged_proposals_discard', {project_id: this.options.projectId,
        mission_id: missionId, expected_digest: expectedDigest}) as Record<string, unknown>
      if (result.discarded !== true || result.proposal_digest !== expectedDigest || !Array.isArray(result.files)
          || result.files.some(file => typeof file !== 'string')) throw new Error('DZ23 returned an invalid staged proposal discard receipt')
      return {discarded: true, replayed: result.replayed === true, proposal_digest: expectedDigest, files: result.files as string[]}
    })
  }

  async close(): Promise<CloseResult> {
    return this.exclusive(() => this.closeExclusive())
  }

  /** Read matching persisted receipts; absence is never treated as proof that a timed-out start did not commit. */
  async reconcileStart(missionId: string): Promise<MissionStartReconciliation> {
    return this.exclusive(async () => {
      const durableIntent = await this.intentStore.get(missionId)
      const uncertainInThisSession = this.uncertainStarts.has(missionId)
      const idempotencyHash = this.uncertainStarts.get(missionId) ?? (durableIntent?.phase === 'pending' ? durableIntent.idempotency_key_sha256 : undefined)
      if (!idempotencyHash) throw new Error('mission start is not marked uncertain in this session')
      try {
        const result = await readParallaxMissionJobReceipts({projectId: this.options.projectId, missionId,
          stateDir: this.options.stateDir, env: this.env, runtimeRoot: this.runtimeRoot, timeoutMs: this.timeoutMs})
        const matching = result.jobReceipts.filter(receipt => receipt.idempotency_key_sha256 === idempotencyHash)
        if (matching.length === 1) {
          await this.intentStore.admit(missionId, idempotencyHash, matching[0].job_id, matching[0].status)
          this.uncertainStarts.delete(missionId)
          return {missionId, outcome:'admitted', evidence:'exact_idempotency_receipt',
            jobs: matching.map(({project_id, mission_id: receiptMissionId, job_id, status}) => {
              this.jobs.set(job_id, {project_id, mission_id: receiptMissionId, lease_token:'', status, ownedBySession:uncertainInThisSession})
              return {job_id, status}
            })}
        }
        if (matching.length > 1) return {missionId, outcome:'unknown', evidence:'duplicate_idempotency_receipts', jobs:[]}
        const evidence = result.jobReceipts.length ? (result.historyTruncated ? 'persisted_job_records_history_truncated' : 'persisted_job_records')
          : !result.missionFound ? 'mission_not_found'
            : result.historyTruncated ? 'history_truncated' : 'mission_found_without_job_receipts'
        return {missionId, outcome: 'unknown', evidence,
          jobs: result.jobReceipts.map(({job_id, status}) => ({job_id, status}))}
      } catch {
        return {missionId, outcome: 'unknown', evidence: 'read_failed', jobs: []}
      }
    })
  }

  /** Attach one unambiguous persisted nonterminal receipt before an explicit owner cancellation. */
  async attachRecoveredMissionJob(missionId: string, expectedJobId?:string): Promise<{job_id:string;status:Dz23PersistedJobStatus}> {
    if (!ID.test(missionId) || this.localMissionControlMissionId !== missionId) throw new TypeError('recovered mission is outside the local-control binding')
    const result = await readParallaxMissionJobReceipts({projectId:this.options.projectId,missionId,stateDir:this.options.stateDir,
      env:this.env,runtimeRoot:this.runtimeRoot,timeoutMs:this.timeoutMs})
    if (!result.missionFound || result.historyTruncated) throw new Error('Persisted mission history is absent or truncated; local cancellation is refused')
    const receipt=selectRecoveredMissionReceipt(result.jobReceipts,expectedJobId)
    this.jobs.set(receipt.job_id,{project_id:this.options.projectId,mission_id:missionId,lease_token:'',status:receipt.status,ownedBySession:false,recoveredLocally:true})
    return {job_id:receipt.job_id,status:receipt.status}
  }

  async pendingStarts() { return this.intentStore.pending() }

  private async closeExclusive(): Promise<CloseResult> {
    if (this.closed && !this.client && !this.transport) return {cleanupConfirmed: !this.cleanupUnconfirmed, unresolvedMissionIds: this.unresolvedMissionIds()}
    let confirmed = true
    for (const [id, job] of this.jobs) {
      if (TERMINAL.has(job.status)) continue
      try {
        const before = await this.readJobStatus(id, job)
        job.status = before.status
        if (TERMINAL.has(job.status)) continue
        // A confirmed pause is durable user intent. Closing the local MCP process
        // must not turn that pause into a cancellation behind the owner's back.
        if (job.status === 'paused') continue
        try {
          if (job.ownedBySession) await this.call('mission_cancel', {job_id:id,...(job.lease_token?{lease_token:job.lease_token}:{})})
          else await this.call('mission_cancel_local',{project_id:job.project_id,mission_id:job.mission_id,owner_capability:this.localMissionControlCapability})
        }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'mission_lease_lost') throw error
          const after = await this.readJobStatus(id, job)
          job.status = after.status
          if (!TERMINAL.has(job.status)) throw error
        }
        const deadline = Date.now() + this.timeoutMs
        do {
          const result = await this.readJobStatus(id, job)
          job.status = result.status
          if (TERMINAL.has(job.status)) break
          await new Promise(r => setTimeout(r, 50))
        } while (Date.now() < deadline)
        if (!TERMINAL.has(job.status)) confirmed = false
      } catch { confirmed = false }
    }
    if (!confirmed) return {cleanupConfirmed: false, unresolvedMissionIds: this.unresolvedMissionIds()}
    const client = this.client; const transport = this.transport
    const pid = transport?.pid ?? null
    await client?.close().catch(() => { confirmed = false })
    await transport?.close().catch(() => { confirmed = false })
    if (pid !== null) {
      const deadline = Date.now() + this.timeoutMs
      while (Date.now() < deadline) {
        try {
          process.kill(pid, 0)
          await new Promise(r => setTimeout(r, 50))
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') break
          confirmed = false
          break
        }
      }
      try { process.kill(pid, 0); confirmed = false } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') confirmed = false
      }
    }
    this.closed = true
    if (!confirmed) this.cleanupUnconfirmed = true
    else { this.client = undefined; this.transport = undefined }
    return {cleanupConfirmed: confirmed, unresolvedMissionIds: this.unresolvedMissionIds()}
  }

  private unresolvedMissionIds(): string[] {
    const unresolved = new Set(this.uncertainStarts.keys())
    for (const job of this.jobs.values()) if (!TERMINAL.has(job.status) && job.status !== 'paused') unresolved.add(job.mission_id)
    return [...unresolved]
  }

  private validate(args: MissionArgs): void {
    if (!args || typeof args !== 'object' || args.project_id !== this.options.projectId || typeof args.goal !== 'string' || !args.goal.length || args.goal.length > 8000) throw new TypeError('invalid mission arguments or project scope')
    const allowed = new Set(['project_id','mission_id','goal','acceptance_criteria','roles','routing_strategy','max_iterations','plan','resume_plan','idempotency_key'])
    if (Object.keys(args).some(k => !allowed.has(k))) throw new TypeError('unsupported mission argument')
    if (args.idempotency_key !== undefined && (typeof args.idempotency_key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(args.idempotency_key))) throw new TypeError('invalid idempotency_key')
    args.mission_id ??= `parallax-${crypto.randomUUID()}`
    if (!ID.test(args.mission_id)) throw new TypeError('invalid mission_id')
    if (args.max_iterations !== undefined && (!Number.isInteger(args.max_iterations) || args.max_iterations < 1 || args.max_iterations > 20)) throw new TypeError('max_iterations outside DZ23 schema')
    if (args.plan && (!Array.isArray(args.plan.nodes) || args.plan.nodes.length < 1 || args.plan.nodes.length > 30 || Object.keys(args.plan).some(k => k !== 'nodes'))) throw new TypeError('plan outside DZ23 schema')
    const providerMode = Boolean(this.options.providerGateway && this.options.missionBudget)
    if (!args.plan) {
      const roles = ['architect','backend','frontend','security','qa','devops','reviewer']
      const strategies = ['first','round_robin','provider_diversity','model_diversity','cost_optimized','latency_optimized']
      if (!this.options.allowNativeSwarm || !providerMode || !Number.isSafeInteger(this.options.missionMaxCalls)
          || this.options.missionMaxCalls! < 1 || this.options.missionMaxCalls! > 100 || args.resume_plan !== undefined
          || (this.options.missionBudget?.routingMode !== undefined && this.options.missionBudget.routingMode !== 'manual')
          || (args.roles !== undefined && (!Array.isArray(args.roles) || !args.roles.length || args.roles.length > 7 || args.roles.some(role => !roles.includes(String(role)))))
          || (args.routing_strategy !== undefined && !strategies.includes(String(args.routing_strategy)))) {
        throw new TypeError('Native swarm requires explicit authorization, bounded calls and valid routing options')
      }
      const configured = new Set((this.options.missionBudget?.targets ?? []).map(target => `${target.providerId}:${target.model}`))
      const gateway = new Set((this.options.providerGateway?.routes ?? []).flatMap(route => route.models.map(model => `${route.providerId}:${model}`)))
      if (configured.size < 2 || configured.size !== gateway.size || [...configured].some(target => !gateway.has(target))) {
        throw new TypeError('Native swarm targets, prices, and gateway must match exactly')
      }
      return
    }
    if (!providerMode && args.plan.nodes.some(node => node?.executor !== 'acp')) throw new TypeError('mission session requires an explicit ACP-only plan; provider-router execution is not authorized here')
    for (const node of args.plan?.nodes ?? []) {
      const allowedNodeKeys = new Set(['id','title','role','prompt','task_type','executor','acp_policy','target','output_schema','depends_on','max_attempts'])
      const roles = ['worker','architect','backend','frontend','security','qa','devops','reviewer']
      const taskTypes = ['general','code','review','design','security','testing','ops','summary']
      const invalidRole = node?.role !== undefined && !roles.includes(String(node.role))
      const invalidTaskType = node?.task_type !== undefined && !taskTypes.includes(String(node.task_type))
      const invalidAcpPolicy = node?.acp_policy !== undefined && !['READ_ONLY_REVIEW', 'STAGED_EXECUTION'].includes(String(node.acp_policy))
      const invalidAcpRole = node?.executor === 'acp' && (node?.role === 'reviewer'
        ? node.acp_policy !== undefined && node.acp_policy !== 'READ_ONLY_REVIEW'
        : node.acp_policy !== 'STAGED_EXECUTION')
      if (!node || typeof node !== 'object' || Object.keys(node).some(key => !allowedNodeKeys.has(key))
          || typeof node.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(node.id)
          || typeof node.prompt !== 'string' || !node.prompt.trim() || node.prompt.length > 32_000
          || (node.title !== undefined && (typeof node.title !== 'string' || node.title.length > 200))
          || invalidRole || invalidTaskType || invalidAcpRole || invalidAcpPolicy
          || (providerMode ? (node.executor === 'acp' || (node.executor !== undefined && node.executor !== 'delegate'))
            : (node.executor !== undefined && node.executor !== 'acp' || node.target !== undefined))
          || (node.target !== undefined && (typeof node.target !== 'string' ||
            !(providerMode && this.options.missionBudget?.routingMode === 'adaptive' && node.target === 'auto') &&
            !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}:[^\s,\0]{1,256}$/.test(node.target)))
          || (node.depends_on !== undefined && (!Array.isArray(node.depends_on) || node.depends_on.length > 30 || node.depends_on.some(dep => typeof dep !== 'string' || dep.length > 64)))
          || (node.max_attempts !== undefined && (typeof node.max_attempts !== 'number' || !Number.isInteger(node.max_attempts) || node.max_attempts < 1 || node.max_attempts > 3))
          || (node.output_schema !== undefined && (!node.output_schema || typeof node.output_schema !== 'object' || Array.isArray(node.output_schema)))) {
        throw new TypeError('mission plan node outside DZ23 schema')
      }
    }
    if (providerMode) {
      const targets = new Set(args.plan.nodes.map(node => typeof node?.target === 'string' ? node.target : ''))
      const adaptive = this.options.missionBudget?.routingMode === 'adaptive'
      if (adaptive ? targets.size !== 1 || !targets.has('auto') : targets.has('') || targets.size < 2) {
        throw new TypeError('provider mission requires targets matching its authorized routing mode')
      }
      const configured = new Set((this.options.missionBudget?.targets ?? []).map(target => `${target.providerId}:${target.model}`))
      const gateway = new Set((this.options.providerGateway?.routes ?? []).flatMap(route => route.models.map(model => `${route.providerId}:${model}`)))
      if ((!adaptive && (targets.size !== configured.size || [...targets].some(target => !configured.has(target))))
          || configured.size !== gateway.size || [...configured].some(target => !gateway.has(target))) {
        throw new TypeError('provider mission targets, prices, and gateway allowlist must match exactly')
      }
      const nodeById = new Map(args.plan.nodes.map(node => [String(node.id), node]))
      const reviewers = args.plan.nodes.filter(node => node.role === 'reviewer')
      if (!reviewers.length || reviewers.length === args.plan.nodes.length) throw new TypeError('provider mission requires executor work and at least one reviewer node')
      for (const reviewer of reviewers) {
        if (!Array.isArray(reviewer.depends_on) || reviewer.depends_on.length === 0
            || [...missionReviewAncestors(reviewer.depends_on.map(String), nodeById)]
              .some(id => !adaptive && nodeById.get(id)?.target === reviewer.target)) {
          throw new TypeError('every reviewer must depend on a node pinned to a different provider:model target')
        }
      }
    }
  }
  private requireJob(id: string): Job { const job = this.jobs.get(id); if (!job) throw new Error('job is not owned by this session'); return job }
  private async readJobStatus(jobId:string, job:Job):Promise<Record<string,unknown> & {status:string}> {
    const value = await this.call('mission_status_job',{job_id:jobId,project_id:job.project_id,mission_id:job.mission_id})
    if (!value || typeof value !== 'object' || Array.isArray(value) || (value as Record<string,unknown>).job_id !== jobId
        || typeof (value as Record<string,unknown>).status !== 'string' || !JOB_STATUSES.has((value as {status:string}).status)) {
      throw Object.assign(new Error('DZ23 returned an invalid mission_status_job receipt; local status was preserved'),
        {code:'mission_status_receipt_invalid'})
    }
    const result=value as Record<string,unknown> & {status:string}
    this.checkScope(result,job)
    return result
  }
  private markStartUncertain(missionId: string, idempotencyHash: string, cause: unknown): Error {
    this.closed = true
    this.uncertainStarts.set(missionId, idempotencyHash)
    const causeName = cause instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,60}Error$/.test(cause.name) ? cause.name : 'UnknownError'
    return Object.assign(new Error(`DZ23 mission_start outcome is unknown; reconcile mission ${missionId} before retry`),
      {code: 'mission_start_outcome_unknown', missionId, causeName})
  }
  private checkScope(value: Record<string, unknown>, job: Job): void { if (value.project_id !== job.project_id || value.mission_id !== job.mission_id) throw new Error('DZ23 result outside bound project/mission') }
  private withoutLease<T extends Record<string, unknown>>(value: T): T { const {lease_token: _secret, ...safe} = value; return safe as T }
  private async ensureStarted(): Promise<void> {
    if (this.client) return
    if (this.closed) throw new Error('mission runtime session is closed')
    if (!this.starting) this.starting = (async () => {
      const runtime = await resolveDz23Node(this.env); if (!runtime) throw new Error('supported DZ23 Node runtime unavailable')
      const transport = new StdioClientTransport({command: runtime.executable, args: [resolve(this.runtimeRoot, 'src/index.js'), '--stdio',
          ...(this.options.providerGateway ? ['--no-queue-recovery'] : [])], cwd: this.runtimeRoot,
        env: {...dz23RuntimeEnvironment(this.env, resolve(this.options.stateDir), runtime.runAsElectron, this.options.providerGateway,
          undefined, this.options.missionBudget, this.options.workspaceRoots, this.options.acpMission,
          this.localMissionControlMissionId ? {projectId:this.options.projectId,missionId:this.localMissionControlMissionId,
            ownerCapability:this.localMissionControlCapability} : undefined),
          ...(this.options.acpMission ? {PARALLAX_NATIVE_BOOTSTRAP_CAPABILITY:this.nativeBootstrapCapability} : {})}, stderr: 'pipe'})
      const client = new Client({name:'parallax-dz23-mission-session',version:'0.4.6'},{capabilities:{}})
      try {
        await withTimeout(client.connect(transport), this.timeoutMs, 'DZ23 runtime handshake timed out')
        this.transport = transport; this.client = client
      } catch (error) {
        this.closed = true
        const pid = transport.pid
        try {
          await client.close()
          await transport.close()
          if (pid !== null) {
            const deadline = Date.now() + this.timeoutMs
            while (Date.now() < deadline) {
              try { process.kill(pid, 0); await new Promise(r => setTimeout(r, 50)) }
              catch (closeError) { if ((closeError as NodeJS.ErrnoException).code === 'ESRCH') break; throw closeError }
            }
            try { process.kill(pid, 0); throw new Error('DZ23 runtime process survived a failed session handshake') }
            catch (closeError) { if ((closeError as NodeJS.ErrnoException).code !== 'ESRCH') throw closeError }
          }
        } catch (closeError) {
          this.cleanupUnconfirmed = true
          throw closeError
        }
        throw error
      }
    })().finally(() => { this.starting = undefined })
    await this.starting
  }
  private async bindNativeMissionSession(): Promise<void> {
    if (!this.options.acpMission) return
    const missionId = this.localMissionControlMissionId
    if (!missionId || !this.client) throw new Error('Native mission scope is unavailable')
    if (this.nativeBoundMissionId === missionId) return
    if (this.nativeBoundMissionId) throw new Error('Native session is bound to a different mission')
    const binding = createDesktopNativeSessionBinding(this.options.projectId, missionId)
    const receipt = await withTimeout(this.client.callTool({
      name: 'parallax_private_native_session_bind', arguments: {...binding, capability:this.nativeBootstrapCapability},
    }), this.timeoutMs, 'DZ23 native session binding timed out')
    const content = receipt.content
    if (receipt.isError || !Array.isArray(content) || content.length !== 1 ||
        content[0]?.type !== 'text' || content[0].text !== '{"version":1,"bound":true}') {
      throw new Error('DZ23 native session binding was not confirmed')
    }
    this.nativeBoundMissionId = missionId
  }

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const response = await this.client!.callTool({name, arguments: args}, undefined, {timeout: this.timeoutMs})
    if (response.isError) {
      const result = response.structuredContent as {error?: {code?: unknown}} | undefined
      const code = typeof result?.error?.code === 'string' ? result.error.code.slice(0, 80) : 'tool_error'
      throw Object.assign(new Error(`DZ23 ${name} failed (${code})`), {code})
    }
    return response.structuredContent ?? {}
  }
  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue
    let release!: () => void
    this.queue = new Promise<void>(resolveQueue => { release = resolveQueue })
    await previous
    try { return await operation() } finally { release() }
  }
}
