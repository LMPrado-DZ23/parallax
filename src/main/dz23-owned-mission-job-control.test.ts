import { describe, expect, it, vi } from 'vitest'
import { controlOwnedMissionJob } from './dz23-owned-mission-job-control'

const owner={projectId:'parallax-project-a',projectName:'Project A',missionId:'mission-a'}

describe('owner-confirmed app mission job control',()=>{
  it('does not dispatch pause after owner decline',async()=>{
    const pause=vi.fn(async()=>({status:'running',pause_requested:true}))
    const result=await controlOwnedMissionJob({tool:'mission_pause',jobId:'job-a'},{owner,signal:new AbortController().signal,
      confirm:async()=>false,pause,cancel:async()=>({status:'cancelled'}),resume:async()=>({status:'resumed'})})
    expect(result).toEqual({job_id:'job-a',status:'owner_declined',pause_requested:false})
    expect(pause).not.toHaveBeenCalled()
  })

  it('dispatches the exact pause after confirmation and projects a bounded receipt',async()=>{
    const pause=vi.fn(async()=>({job_id:'job-a',status:'running',pause_requested:true,project_id:'secret-project',lease_token:'hidden'}))
    const result=await controlOwnedMissionJob({tool:'mission_pause',jobId:'job-a'},{owner,signal:new AbortController().signal,
      confirm:async()=>true,pause,cancel:async()=>({status:'cancelled'}),resume:async()=>({status:'resumed'})})
    expect(result).toEqual({job_id:'job-a',status:'running',pause_requested:true})
    expect(JSON.stringify(result)).not.toContain('hidden')
    expect(pause).toHaveBeenCalledTimes(1)
  })

  it('does not dispatch cancel when cancellation aborts while confirmation is open',async()=>{
    const controller=new AbortController()
    const cancel=vi.fn(async()=>({status:'cancelled'}))
    const pending=controlOwnedMissionJob({tool:'mission_cancel',jobId:'job-a'},{owner,signal:controller.signal,
      confirm:async()=>{controller.abort();return true},pause:async()=>({}),cancel,resume:async()=>({})})
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(cancel).not.toHaveBeenCalled()
  })

  it('does not dispatch after the selected mission changes during confirmation',async()=>{
    const pause=vi.fn(async()=>({status:'running',pause_requested:true}))
    await expect(controlOwnedMissionJob({tool:'mission_pause',jobId:'job-a'},{
      owner,signal:new AbortController().signal,confirm:async()=>true,isCurrent:async()=>false,
      pause,cancel:async()=>({}),resume:async()=>({}),
    })).rejects.toThrow(/missao selecionada mudou/)
    expect(pause).not.toHaveBeenCalled()
  })

  it('keeps app-session lease private and returns only the resumed job handle',async()=>{
    const resume=vi.fn(async()=>({status:'resumed',project_id:owner.projectId,mission_id:owner.missionId,
      job_id:`job-${'3'.repeat(36)}`,job_status:'queued',lease_token:'hidden'}))
    const result=await controlOwnedMissionJob({tool:'mission_resume',jobId:'job-old'},{owner,signal:new AbortController().signal,
      pause:async()=>({}),cancel:async()=>({}),resume})
    expect(result).toEqual({status:'resumed',project_id:owner.projectId,mission_id:owner.missionId,job_id:`job-${'3'.repeat(36)}`,job_status:'queued'})
    expect(JSON.stringify(result)).not.toContain('hidden')
    expect(resume).toHaveBeenCalledTimes(1)
  })

  it('rejects caller-supplied lease tokens before any mission operation',async()=>{
    const resume=vi.fn(async()=>({status:'resumed'}))
    await expect(controlOwnedMissionJob({tool:'mission_resume',jobId:'job-old',leaseToken:'caller-token'},
      {owner,signal:new AbortController().signal,pause:async()=>({}),cancel:async()=>({}),resume})).rejects.toThrow(/keep their lease internal/)
    expect(resume).not.toHaveBeenCalled()
  })

  it('rejects a resume receipt that changes project or mission scope',async()=>{
    const resume=vi.fn(async()=>({status:'resumed',project_id:'project-b',mission_id:owner.missionId,
      job_id:`job-${'4'.repeat(36)}`,job_status:'queued'}))
    await expect(controlOwnedMissionJob({tool:'mission_resume',jobId:'job-old'},
      {owner,signal:new AbortController().signal,pause:async()=>({}),cancel:async()=>({}),resume})).rejects.toThrow(/invalid app-owned mission resume receipt/i)
  })
})
