import { describe, expect, it, vi } from 'vitest'
import { resolve } from 'node:path'
import { Dz23MissionRuntimeSession } from './dz23-mission-runtime-session'

function sessionForCancel(ownedBySession: boolean) {
  const session = new Dz23MissionRuntimeSession({projectId:'project-a',stateDir:resolve('.cache','cancel-receipt-test')})
  const internal = session as unknown as {
    jobs: Map<string, {project_id:string; mission_id:string; lease_token:string; status:string; ownedBySession:boolean}>
    ensureStarted: () => Promise<void>
    call: (name:string, args:Record<string,unknown>) => Promise<unknown>
  }
  const job = {project_id:'project-a',mission_id:'mission-a',lease_token:'internal-lease',status:'running',ownedBySession}
  internal.jobs.set('job-a',job)
  vi.spyOn(internal,'ensureStarted').mockResolvedValue()
  const call = vi.spyOn(internal,'call').mockResolvedValueOnce({job_id:'job-a',project_id:'project-a',mission_id:'mission-a',status:'running'})
  return {session,job,call}
}

describe('mission cancellation receipts', () => {
  it('accepts the live runtime receipt and keeps internal fields private', async () => {
    const {session,job,call} = sessionForCancel(true)
    call.mockResolvedValueOnce({job_id:'job-a',status:'cancelling',lease_token:'private'})
    await expect(session.cancel('job-a')).resolves.toEqual({job_id:'job-a',status:'cancelling'})
    expect(call).toHaveBeenLastCalledWith('mission_cancel',{job_id:'job-a',lease_token:'internal-lease'})
    expect(job.status).toBe('cancelling')
  })

  it('requires project and mission scope for local cancellation', async () => {
    const {session,job,call} = sessionForCancel(false)
    call.mockResolvedValueOnce({job_id:'job-a',project_id:'project-b',mission_id:'mission-a',status:'cancelled'})
    await expect(session.cancel('job-a')).rejects.toThrow(/outside bound project\/mission/)
    expect(call).toHaveBeenLastCalledWith('mission_cancel_local',expect.objectContaining({project_id:'project-a',mission_id:'mission-a'}))
    expect(job.status).toBe('running')
  })

  it.each([null, {job_id:'job-b',status:'cancelled'}, {job_id:'job-a',status:'invented'}])(
    'rejects malformed live receipt %j without changing local state', async receipt => {
      const {session,job,call} = sessionForCancel(true)
      call.mockResolvedValueOnce(receipt)
      await expect(session.cancel('job-a')).rejects.toThrow(/invalid mission_cancel receipt/)
      expect(job.status).toBe('running')
    })
})
