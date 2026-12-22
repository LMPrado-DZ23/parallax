export type Dz23MemoryErasurePreview = {
  scope: 'project'
  challenge: string
  expires_in_seconds: number
  missions_checked: number
  live_leases: number
  active_jobs: number
  orphaned_active_state: boolean
  blocked: boolean
  automatic_backups: string
  external_manual_backups: 'NOT_VERIFIED'
}

export type Dz23MemoryErasureReceipt = {
  erased: true
  scope: 'project'
  removed_entries: number
  removed_missions: number
  receipts_removed: number
  usage_removed: number
  expired_lease_records_removed: number
  automatic_backups: {status: string; files_seen: number; files_rewritten: number}
  external_manual_backups: 'NOT_VERIFIED'
}

export type Dz23MemoryErasureSummary = Omit<Dz23MemoryErasurePreview, 'challenge'>

export interface Dz23MemoryErasureSession {
  previewMemoryErasure(): Promise<Dz23MemoryErasurePreview>
  confirmMemoryErasure(challenge: string): Promise<Dz23MemoryErasureReceipt>
}

type PendingPreview = {challenge: string; expiresAt: number; preview: Dz23MemoryErasureSummary}

function validProjectId(projectId: string): boolean {
  return typeof projectId === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/.test(projectId)
}

function validatePreview(value: Dz23MemoryErasurePreview): void {
  if (!value || value.scope !== 'project' || typeof value.challenge !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(value.challenge)
      || value.expires_in_seconds !== 300 || !Number.isSafeInteger(value.missions_checked) || value.missions_checked < 0
      || !Number.isSafeInteger(value.live_leases) || value.live_leases < 0 || !Number.isSafeInteger(value.active_jobs) || value.active_jobs < 0
      || typeof value.orphaned_active_state !== 'boolean' || typeof value.blocked !== 'boolean'
      || typeof value.automatic_backups !== 'string' || value.automatic_backups.length > 256
      || value.external_manual_backups !== 'NOT_VERIFIED') throw new Error('DZ23 returned an invalid project memory erasure preview')
  const observedBlock = value.live_leases > 0 || value.active_jobs > 0 || value.orphaned_active_state
  if (value.blocked !== observedBlock) throw new Error('DZ23 project erasure preview has inconsistent blocking state')
}

function validateReceipt(value: Dz23MemoryErasureReceipt): void {
  if (!value || value.erased !== true || value.scope !== 'project'
      || !['removed_entries', 'removed_missions', 'receipts_removed', 'usage_removed', 'expired_lease_records_removed']
        .every(key => Number.isSafeInteger(value[key as keyof Dz23MemoryErasureReceipt]) && Number(value[key as keyof Dz23MemoryErasureReceipt]) >= 0)
      || !value.automatic_backups || typeof value.automatic_backups.status !== 'string'
      || !Number.isSafeInteger(value.automatic_backups.files_seen) || value.automatic_backups.files_seen < 0
      || !Number.isSafeInteger(value.automatic_backups.files_rewritten) || value.automatic_backups.files_rewritten < 0
      || value.automatic_backups.files_rewritten > value.automatic_backups.files_seen
      || value.external_manual_backups !== 'NOT_VERIFIED') throw new Error('Project memory erasure result is invalid; do not retry until runtime recovery is checked')
}

/** Main-process coordinator for the runtime's scoped, one-use, five-minute erasure challenge. */
export class Dz23MemoryErasureCoordinator {
  private readonly pending = new Map<string, PendingPreview>()

  constructor(private readonly getSession: (projectId: string) => Dz23MemoryErasureSession, private readonly now = () => Date.now()) {}

  async preview(projectId: string): Promise<Dz23MemoryErasureSummary> {
    if (!validProjectId(projectId)) throw new TypeError('A valid registered project is required')
    const result = await this.getSession(projectId).previewMemoryErasure()
    validatePreview(result)
    const preview: Dz23MemoryErasureSummary = {
      scope: result.scope, expires_in_seconds: result.expires_in_seconds, missions_checked: result.missions_checked,
      live_leases: result.live_leases, active_jobs: result.active_jobs, orphaned_active_state: result.orphaned_active_state,
      blocked: result.blocked, automatic_backups: result.automatic_backups, external_manual_backups: result.external_manual_backups,
    }
    this.pending.set(projectId, {challenge: result.challenge, expiresAt: this.now() + result.expires_in_seconds * 1000, preview})
    return preview
  }

  async confirm(projectId: string, ownerApproved: boolean): Promise<{status: 'cancelled'} | {status: 'blocked'; preview: Dz23MemoryErasureSummary} | {status: 'erased'; receipt: Dz23MemoryErasureReceipt}> {
    if (!validProjectId(projectId)) throw new TypeError('A valid registered project is required')
    const pending = this.pending.get(projectId)
    this.pending.delete(projectId)
    if (!pending || pending.expiresAt <= this.now()) throw new Error('Preview expired or missing; create a new preview')
    if (!ownerApproved) return {status: 'cancelled'}
    if (pending.preview.blocked) return {status: 'blocked', preview: pending.preview}
    const receipt = await this.getSession(projectId).confirmMemoryErasure(pending.challenge)
    validateReceipt(receipt)
    return {status: 'erased', receipt}
  }

  getPendingPreview(projectId: string): Dz23MemoryErasureSummary | null {
    if (!validProjectId(projectId)) return null
    const pending = this.pending.get(projectId)
    if (!pending || pending.expiresAt <= this.now()) {
      this.pending.delete(projectId)
      return null
    }
    return {...pending.preview}
  }

  discard(projectId: string): void {
    if (!validProjectId(projectId)) return
    this.pending.delete(projectId)
  }
}
