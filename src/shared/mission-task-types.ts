export const MISSION_TASK_TYPES = ['general', 'code', 'review', 'design', 'security', 'testing', 'ops', 'summary'] as const
export type MissionTaskType = typeof MISSION_TASK_TYPES[number]
export type MissionComplexity = Partial<Record<MissionTaskType, Array<1 | 2 | 3 | 4>>>

export function missionTaskType(role: unknown, explicit: unknown): MissionTaskType {
  if (MISSION_TASK_TYPES.includes(explicit as MissionTaskType)) return explicit as MissionTaskType
  const defaults: Record<string, MissionTaskType> = {worker:'general', architect:'design', backend:'code',
    frontend:'code', security:'security', qa:'testing', devops:'ops', reviewer:'review'}
  return typeof role === 'string' && Object.hasOwn(defaults, role) ? defaults[role] : 'general'
}
