type MissionSessionRef = { projectId: string; jobId: string }

/** Resolve only an exact job ID owned by the currently selected registered project. */
export function findSelectedMissionJobOwner(
  jobId: string,
  selectedProjectId: string,
  providerMissions: ReadonlyMap<string, MissionSessionRef>,
  acpMissions: ReadonlyMap<string, MissionSessionRef>,
): { projectId: string; missionId: string; kind: 'provider' | 'acp' } | undefined {
  if (!jobId || !selectedProjectId) return undefined
  const matches: Array<{ projectId: string; missionId: string; kind: 'provider' | 'acp' }> = []
  for (const [missionId, session] of providerMissions) {
    if (session.jobId === jobId && session.projectId === selectedProjectId) matches.push({projectId:session.projectId,missionId,kind:'provider'})
  }
  for (const [missionId, session] of acpMissions) {
    if (session.jobId === jobId && session.projectId === selectedProjectId) matches.push({projectId:session.projectId,missionId,kind:'acp'})
  }
  return matches.length === 1 ? matches[0] : undefined
}
