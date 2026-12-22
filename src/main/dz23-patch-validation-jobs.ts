import { randomUUID } from 'node:crypto'
import { sanitizeExternal } from './redact'

export type PatchValidationJobStatus = 'running'|'cancel_requested'|'succeeded'|'command_failed'|'timed_out'|'cancelled'|'cancel_unconfirmed'|'start_failed'
export type PatchValidationJobSnapshot = {job_id:string;project_id:string;status:PatchValidationJobStatus;started_at:string;completed_at?:string;result?:Record<string,unknown>;error?:string}
type Job = PatchValidationJobSnapshot & {controller:AbortController;done:Promise<void>;active:boolean}
const KEEP_FINISHED_MS=30*60_000
const MAX_JOBS=50

export class Dz23PatchValidationJobs {
  private readonly jobs=new Map<string,Job>()
  start(projectId:string,run:(signal:AbortSignal)=>Promise<Record<string,unknown>>):PatchValidationJobSnapshot {
    this.prune()
    if([...this.jobs.values()].some(job=>job.active)) throw new Error('A patch validation job is already running.')
    while(this.jobs.size>=MAX_JOBS) {
      const terminal=[...this.jobs].find(([,job])=>!job.active)
      if(!terminal) throw new Error('The local patch validation job limit has been reached.')
      this.jobs.delete(terminal[0])
    }
    if(typeof projectId!=='string'||!/^parallax-[a-f0-9]{32}$/.test(projectId)||typeof run!=='function') throw new TypeError('Invalid patch validation job request.')
    const job:Job={job_id:`job-${randomUUID()}`,project_id:projectId,status:'running',started_at:new Date().toISOString(),controller:new AbortController(),done:Promise.resolve(),active:true}
    this.jobs.set(job.job_id,job)
    job.done=(async()=>{
      try {
        const result=await run(job.controller.signal)
        job.result=boundedPatchResult(result)
        job.status=result.cancelled===true?'cancelled':result.cancel_requested===true&&result.termination_failed===true?'cancel_unconfirmed'
          :result.timed_out===true?'timed_out':result.passed===true?'succeeded':result.applied===true?'command_failed':'start_failed'
      } catch(error) {
        job.error=error instanceof Error?error.message.slice(0,1500):String(error).slice(0,1500)
        job.status=job.controller.signal.aborted?'cancel_unconfirmed':'start_failed'
      } finally {job.active=false;job.completed_at=new Date().toISOString()}
    })()
    return this.snapshot(job)
  }
  get(projectId:string,jobId:string):PatchValidationJobSnapshot|undefined {
    this.prune()
    const job=this.jobs.get(jobId)
    return job?.project_id===projectId?this.snapshot(job):undefined
  }
  async cancel(projectId:string,jobId:string,waitMs=10_000):Promise<PatchValidationJobSnapshot|undefined> {
    const job=this.jobs.get(jobId)
    if(!job||job.project_id!==projectId) return undefined
    if(job.status==='running') {
      job.status='cancel_requested'
      job.controller.abort()
      let timer:ReturnType<typeof setTimeout>|undefined
      let finished=false
      try { await Promise.race([job.done.then(()=>{finished=true}),new Promise(resolve=>{timer=setTimeout(resolve,Math.max(0,waitMs))})]) }
      finally { if(timer) clearTimeout(timer) }
      if(!finished&&job.active) job.status='cancel_unconfirmed'
    }
    return this.snapshot(job)
  }
  private snapshot(job:Job):PatchValidationJobSnapshot {
    let result=job.result
    if(result) {
      const projected={...result}
      let outputTruncated=projected.output_truncated===true
      for(const key of ['stdout','stderr']) if(typeof projected[key]==='string') {
        const raw=projected[key] as string
        if(raw.length>64_000) outputTruncated=true
        projected[key]=sanitizeExternal(raw.slice(-64_000),64_000)
      }
      if(outputTruncated) projected.output_truncated=true
      result=projected
    }
    return {job_id:job.job_id,project_id:job.project_id,status:job.status,started_at:job.started_at,
      ...(job.completed_at?{completed_at:job.completed_at}:{}),...(result?{result}:{}),...(job.error?{error:sanitizeExternal(job.error,1500)}:{})}
  }
  private prune() {
    const now=Date.now()
    for(const [id,job] of this.jobs) if(job.completed_at&&now-Date.parse(job.completed_at)>KEEP_FINISHED_MS) this.jobs.delete(id)
  }
}

const RESULT_KEYS=new Set(['mode','network','head','files_changed','applied','command','passed','exit_code','timed_out','output_limit_exceeded',
  'termination_failed','cancel_requested','cancelled','cancelled_before_start','spawn_error','duration_ms','stdout','stderr',
  'staging_estimate_bytes','staging_limit_bytes','staging_enforcement','original_workspace_modified','cleanup_failed','cleanup_error',
  'stage_failure','stage_ready','producer_failure'])
function boundedPatchResult(result:Record<string,unknown>):Record<string,unknown> {
  const bounded:Record<string,unknown>={}
  let outputTruncated=result.output_truncated===true
  for(const [key,value] of Object.entries(result)) {
    if(!RESULT_KEYS.has(key)) continue
    if(typeof value==='string') {
      const limit=key==='stdout'||key==='stderr'?64_000:2000
      if(value.length>limit&&(key==='stdout'||key==='stderr')) outputTruncated=true
      bounded[key]=sanitizeExternal(value.slice(0,limit),limit)
    }
    else if(typeof value==='number'&&Number.isFinite(value)) bounded[key]=value
    else if(typeof value==='boolean'||value===null) bounded[key]=value
    else if(key==='files_changed'&&Array.isArray(value)) bounded[key]=value.slice(0,256).filter((item):item is string=>typeof item==='string').map(item=>sanitizeExternal(item.slice(0,1000),1000))
  }
  if(outputTruncated) bounded.output_truncated=true
  return bounded
}
