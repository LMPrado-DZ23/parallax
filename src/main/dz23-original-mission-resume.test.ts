import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOriginalMissionStart } from './dz23-original-mission-route'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'
import { missionStartIntentHash } from './dz23-mission-runtime-session'
import { validateDz23ProviderMissionStart } from './dz23-mission-consent'
import { originalMissionPolicySchema } from '../shared/original-mission-policy'

const projectId = 'parallax-0123456789abcdef0123456789abcdef'
const oldJob = 'job-01234567-89ab-cdef-0123-456789abcdef'
const newJob = 'job-11234567-89ab-cdef-0123-456789abcdef'
const request = {project_id:projectId, mission_id:'resume-one', goal:'Review local changes'}
const policy = originalMissionPolicySchema.parse({
  planWhenMissing:'single_worker_review', executorTarget:'openai:worker', reviewerTarget:'anthropic:reviewer',
  targets:[
    {providerId:'openai',model:'worker',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
    {providerId:'anthropic',model:'reviewer',baseURL:'https://api.anthropic.com/v1',authSource:'oauth',inputPricePerMillionUsd:3,outputPricePerMillionUsd:4},
  ], dailyLimitUsd:0.1,callLimitUsd:0.05,maxCalls:10,
})
const roots:string[] = []
afterEach(async()=>{ await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true}))) })

async function fixture() {
  const root=await mkdtemp(join(tmpdir(),'parallax-resume-')); roots.push(root)
  const store=new Dz23MissionIntentStore(root,projectId)
  const start=vi.fn(async(adapted:Parameters<typeof validateDz23ProviderMissionStart>[0],id:string,_signal:AbortSignal,binding:string)=>{
    const hash=missionStartIntentHash(validateDz23ProviderMissionStart(adapted).mission,binding)
    await store.prepare(id,hash)
    await store.admit(id,hash,oldJob,'queued')
    return {status:'started' as const,project_id:projectId,mission_id:id,job_id:oldJob,job_status:'queued'}
  })
  const resume=vi.fn(async(_project:string,id:string,_job:string,_signal:AbortSignal)=>{
    return {status:'resumed' as const,project_id:projectId,mission_id:id,job_id:newJob,job_status:'queued'}
  })
  const resolveState=async()=>({projectId,stateDir:root})
  const route=createOriginalMissionStart({resolveState,start,resume})
  return {store,start,resume,route,resolveState}
}

describe('original mission native resume contract',()=>{
  it('requires a durable admitted start and matching request and policy',async()=>{
    const {route,start,resume}=await fixture()
    await expect(route({...request,resume_plan:true},policy)).rejects.toThrow(/persisted admitted/)
    await route(request,policy)
    await expect(route({...request,goal:'changed',resume_plan:true},policy)).rejects.toThrow(/conflict/)
    await expect(route({...request,resume_plan:true},{...policy,maxCalls:9})).rejects.toThrow(/conflict/)
    expect(start).toHaveBeenCalledOnce()
    expect(resume).not.toHaveBeenCalled()
  })
  it('dispatches the persisted job and records the receipt without starting again',async()=>{
    const {route,store,start,resume}=await fixture()
    await route(request,policy)
    expect(await route({...request,resume_plan:true},policy)).toMatchObject({status:'resumed',job_id:newJob})
    expect(resume).toHaveBeenCalledWith(projectId,request.mission_id,oldJob,expect.any(AbortSignal),
      expect.objectContaining({request:expect.objectContaining({mission_id:request.mission_id}),binding:expect.any(String),keyHash:expect.any(String)}))
    expect(await store.get(request.mission_id)).toMatchObject({job_id:newJob,job_status:'queued'})
    expect(await route(request,policy)).toMatchObject({job_id:newJob})
    expect(start).toHaveBeenCalledOnce()
  })
  it('clears the reservation on explicit cancellation',async()=>{
    const {route,store,resume}=await fixture()
    await route(request,policy)
    resume.mockImplementationOnce(async()=>({status:'cancelled'} as never))
    expect(await route({...request,resume_plan:true},policy)).toEqual({status:'cancelled'})
    expect(await store.get(request.mission_id)).not.toHaveProperty('resume_pending')
    expect(await store.get(request.mission_id)).toMatchObject({job_id:oldJob})
  })
  it('keeps an uncertain dispatch reserved across new route instances',async()=>{
    const {route,store,resume,start,resolveState}=await fixture()
    await route(request,policy)
    resume.mockRejectedValueOnce(new Error('transport lost'))
    await expect(route({...request,resume_plan:true},policy)).rejects.toThrow(/transport lost/)
    expect(await store.get(request.mission_id)).toMatchObject({resume_pending:true,job_id:oldJob})
    const reopened=createOriginalMissionStart({resolveState,start,resume})
    await expect(reopened({...request,resume_plan:true},policy)).rejects.toThrow(/unresolved/)
    expect(resume).toHaveBeenCalledOnce()
  })
  it('rejects an out-of-scope receipt and leaves reconciliation required',async()=>{
    const {route,store,resume}=await fixture()
    await route(request,policy)
    resume.mockResolvedValueOnce({status:'resumed',project_id:'other',mission_id:request.mission_id,job_id:newJob,job_status:'queued'})
    await expect(route({...request,resume_plan:true},policy)).rejects.toThrow(/Invalid native/)
    expect(await store.get(request.mission_id)).toMatchObject({resume_pending:true,job_id:oldJob})
  })
})
