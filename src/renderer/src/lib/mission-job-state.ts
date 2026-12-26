import type { Dz23PersistedJobStatus } from '../../../shared/bridge'

export type MissionJobReceipt = {job_id: string; status: Dz23PersistedJobStatus; resumed_as?: string}
export type MissionJobResolution = {jobId: string; status: string; successorPending?: string}

/** Continue observing active jobs, including a pause that has not been confirmed. */
export function shouldPollMission(status: string): boolean {
  return ['queued', 'running', 'retry_wait', 'iteration_completed', 'pausing'].includes(status)
}

/** Resolve the selected mission job from the bounded, read-only receipt list. */
export function resolveMissionJobReceipt(
  jobId: string,
  currentStatus: string,
  receipts: readonly MissionJobReceipt[],
): MissionJobResolution | null {
  const byId = new Map<string, MissionJobReceipt>()
  for (const receipt of receipts) {
    if (byId.has(receipt.job_id)) return null
    byId.set(receipt.job_id, receipt)
  }
  const visited = new Set<string>()
  let currentId = jobId
  while (true) {
    if (visited.has(currentId)) return null
    visited.add(currentId)
    const receipt = byId.get(currentId)
    if (!receipt) return currentId === jobId ? null : {jobId, status: 'resumed', successorPending: currentId}
    if (receipt.resumed_as) {
      currentId = receipt.resumed_as
      continue
    }
    return {jobId: currentId, status: currentId === jobId && currentStatus === 'pausing' && receipt.status === 'running' ? 'pausing' : receipt.status}
  }
}
