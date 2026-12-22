import { describe, expect, it } from 'vitest'
import { findSelectedMissionJobOwner } from './dz23-mission-job-routing'

describe('selected mission job routing', () => {
  it('resolves an exact job only within the selected registered project', () => {
    const provider = new Map([['mission-provider',{projectId:'project-a',jobId:'job-a'}]])
    const acp = new Map([['mission-acp',{projectId:'project-b',jobId:'job-b'}]])
    expect(findSelectedMissionJobOwner('job-a','project-a',provider,acp)).toEqual({projectId:'project-a',missionId:'mission-provider',kind:'provider'})
    expect(findSelectedMissionJobOwner('job-b','project-b',provider,acp)).toEqual({projectId:'project-b',missionId:'mission-acp',kind:'acp'})
    expect(findSelectedMissionJobOwner('job-a','project-b',provider,acp)).toBeUndefined()
    expect(findSelectedMissionJobOwner('job-unknown','project-a',provider,acp)).toBeUndefined()
  })

  it('fails closed when the same job id is ambiguously registered twice', () => {
    const provider = new Map([['mission-provider',{projectId:'project-a',jobId:'job-a'}]])
    const acp = new Map([['mission-acp',{projectId:'project-a',jobId:'job-a'}]])
    expect(findSelectedMissionJobOwner('job-a','project-a',provider,acp)).toBeUndefined()
  })
})
