import type { Dz23PersistedJobStatus } from '../../../shared/bridge'

export type MissionJobReceipt = {job_id: string; status: Dz23PersistedJobStatus; resumed_as?: string}
export type MissionJobResolution = {jobId: string; status: string; successorPending?: string}

/** Resolve the selected mission job from the bounded, read-only receipt list. */
export function resolveMissionJobReceipt(
  jobId: string,
  currentStatus: string,
  receipts: readonly MissionJobReceipt[],
): MissionJobResolution | null {
  const receipt = receipts.find((item) => item.job_id === jobId)
  if (!receipt) return null
  if (receipt.resumed_as) {
    const successor = receipts.find((item) => item.job_id === receipt.resumed_as)
    return successor
      ? {jobId: successor.job_id, status: successor.status}
      : {jobId, status: 'resumed', successorPending: receipt.resumed_as}
  }
  return {jobId, status: currentStatus === 'pausing' && receipt.status === 'running' ? 'pausing' : receipt.status}
}
