import { describe, expect, it } from 'vitest'
import { Dz23PatchValidationJobs } from './dz23-patch-validation-jobs'

const project=`parallax-${'a'.repeat(32)}`

describe('DZ23 local patch validation jobs',()=>{
  it('returns immediately, keeps project scope, and reports only confirmed cancellation',async()=>{
    const jobs=new Dz23PatchValidationJobs()
    let started!:()=>void
    const entered=new Promise<void>(resolve=>{started=resolve})
    const running=jobs.start(project,signal=>new Promise(resolve=>{
      started()
      signal.addEventListener('abort',()=>resolve({cancelled:true,cancel_requested:true,termination_failed:false}),{once:true})
    }))
    expect(running.status).toBe('running')
    await entered
    expect(jobs.get(`parallax-${'b'.repeat(32)}`,running.job_id)).toBeUndefined()
    await expect(jobs.cancel(project,running.job_id)).resolves.toMatchObject({job_id:running.job_id,status:'cancelled'})
    expect(jobs.get(project,running.job_id)).toMatchObject({status:'cancelled',result:{cancelled:true}})
  })

  it('keeps cancellation unconfirmed when the runner cannot prove termination',async()=>{
    const jobs=new Dz23PatchValidationJobs()
    const running=jobs.start(project,signal=>new Promise((_resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(new Error('transport ended before termination was confirmed')),{once:true})
    }))
    await jobs.cancel(project,running.job_id)
    expect(jobs.get(project,running.job_id)).toMatchObject({status:'cancel_unconfirmed'})
  })

  it('classifies real command failure and prevents concurrent jobs',async()=>{
    const jobs=new Dz23PatchValidationJobs()
    let finish!:()=>void
    const running=jobs.start(project,()=>new Promise(resolve=>{finish=()=>resolve({applied:true,passed:false,exit_code:7})}))
    expect(()=>jobs.start(project,async()=>({passed:true}))).toThrow(/already running/i)
    finish()
    await Promise.resolve()
    await Promise.resolve()
    expect(jobs.get(project,running.job_id)).toMatchObject({status:'command_failed',result:{exit_code:7}})
  })

  it('bounds output returned by the desktop job projection',async()=>{
    const jobs=new Dz23PatchValidationJobs()
    const started=jobs.start(project,async()=>({passed:true,stdout:'x'.repeat(70_000),stderr:''}))
    await new Promise(resolve=>setTimeout(resolve,0))
    const status=jobs.get(project,started.job_id)
    expect(status?.status).toBe('succeeded')
    expect(typeof status?.result?.stdout==='string'?status.result.stdout.length:0).toBe(64_000)
    expect(status?.result?.output_truncated).toBe(true)
  })

  it('marks a timed-out cancel as unconfirmed while preventing an overlapping job',async()=>{
    const jobs=new Dz23PatchValidationJobs()
    let finish:(value:Record<string,unknown>)=>void=()=>undefined
    const started=jobs.start(project,()=>new Promise(resolve=>{finish=resolve}))
    const cancelled=await jobs.cancel(project,started.job_id,1)
    expect(cancelled?.status).toBe('cancel_unconfirmed')
    expect(()=>jobs.start(project,async()=>({passed:true}))).toThrow('already running')
    finish({cancelled:true,cancel_requested:true,unknown:'x'.repeat(100_000),stdout:'ok'})
    await new Promise(resolve=>setTimeout(resolve,0))
    expect(jobs.get(project,started.job_id)).toMatchObject({status:'cancelled',result:{stdout:'ok'}})
    expect(jobs.get(project,started.job_id)?.result).not.toHaveProperty('unknown')
    expect(jobs.start(project,async()=>({passed:true})).status).toBe('running')
  })
})
