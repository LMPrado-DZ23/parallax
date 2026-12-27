export type OwnedMissionJobTool = 'mission_pause' | 'mission_resume' | 'mission_cancel'
export type OwnedMissionJob = { projectId: string; projectName: string; missionId: string }
type ControlInput = { tool: OwnedMissionJobTool; jobId: string; leaseToken?: string }
type Dependencies = {
  signal: AbortSignal
  owner: OwnedMissionJob
  isCurrent?: () => Promise<boolean>
  confirm?: (action: 'pause' | 'cancel') => Promise<boolean>
  pause: () => Promise<Record<string, unknown>>
  cancel: () => Promise<Record<string, unknown>>
  resume: () => Promise<Record<string, unknown>>
}

/** Route an app-owned job only after exact owner resolution; app-session leases never cross this boundary. */
export async function controlOwnedMissionJob(input: ControlInput, dependencies: Dependencies): Promise<Record<string, unknown>> {
  const {tool,jobId,leaseToken}=input
  const {signal,owner}=dependencies
  signal.throwIfAborted()
  if (!jobId || jobId.length>128 || !owner.projectId || !owner.missionId) throw new TypeError('Invalid app-owned mission job control request')
  if (leaseToken!==undefined) throw new Error('Parallax-owned mission sessions keep their lease internal; omit lease_token for this job.')
  if (tool==='mission_resume') {
    const result=await dependencies.resume()
    if (result.status==='cancelled') return {job_id:jobId,status:'owner_declined'}
    if (result.status!=='resumed'||result.project_id!==owner.projectId||result.mission_id!==owner.missionId
        ||typeof result.job_id!=='string'||!/^job-[0-9a-f-]{36}$/i.test(result.job_id)
        ||typeof result.job_status!=='string'||result.job_status.length>80) {
      throw new Error('Parallax returned an invalid app-owned mission resume receipt.')
    }
    return {job_id:result.job_id,project_id:owner.projectId,mission_id:owner.missionId,status:'resumed',job_status:result.job_status}
  }
  if (!dependencies.confirm) throw new Error('A native owner confirmation handler is required for this mission action.')
  const allowed=await dependencies.confirm(tool==='mission_pause'?'pause':'cancel')
  signal.throwIfAborted()
  if (!allowed) return tool==='mission_pause'
    ? {job_id:jobId,status:'owner_declined',pause_requested:false}
    : {job_id:jobId,status:'owner_declined'}
  if (dependencies.isCurrent && !await dependencies.isCurrent()) throw new Error('A missao selecionada mudou durante a confirmacao.')
  signal.throwIfAborted()
  if (tool==='mission_pause') {
    const result=await dependencies.pause()
    return {job_id:jobId,status:typeof result.status==='string'?result.status:'unknown',pause_requested:result.pause_requested===true}
  }
  const result=await dependencies.cancel()
  return {job_id:jobId,status:typeof result.status==='string'?result.status:'unknown'}
}
