import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOriginalMissionStart } from './dz23-original-mission-route'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'

const roots:string[]=[]
const projectId='parallax-0123456789abcdef0123456789abcdef'
const policy={executorTarget:'openai:worker',reviewerTarget:'anthropic:reviewer',targets:[
  {providerId:'openai',model:'worker',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
  {providerId:'anthropic',model:'reviewer',baseURL:'https://api.anthropic.com/v1',authSource:'oauth',inputPricePerMillionUsd:3,outputPricePerMillionUsd:4},
],dailyLimitUsd:0.1,callLimitUsd:0.05,maxCalls:10}
const request=()=>({project_id:projectId,mission_id:'mission-one',idempotency_key:'original-key-001',goal:'Implement change',plan:{nodes:[
  {id:'work',role:'worker',prompt:'Implement'}, {id:'review',role:'reviewer',prompt:'Review',depends_on:['work']},
]}})
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})

describe('original mission route',()=>{
  it.each([
    {project_id:'other'}, {mission_id:'other'}, {job_id:'invalid'}, {job_status:'unknown'},
  ])('rejects inconsistent native start receipt %o',async(change)=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-original-receipt-'));roots.push(root)
    const route=createOriginalMissionStart({resolveState:async()=>({projectId,stateDir:root}),
      start:async()=>({status:'started',project_id:projectId,mission_id:'mission-one',
        job_id:`job-${'1'.repeat(36)}`,job_status:'queued',...change})})
    await expect(route(request(),policy)).rejects.toThrow(/Invalid native mission receipt/)
  })
  it('releases the request binding when cancellation precedes the start microtask',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-original-cancel-'));roots.push(root)
    const start=vi.fn(async()=>({status:'cancelled' as const}))
    const route=createOriginalMissionStart({resolveState:async()=>({projectId,stateDir:root}),start})
    const controller=new AbortController()
    const first=route(request(),policy,controller.signal)
    controller.abort()
    await expect(first).rejects.toMatchObject({name:'AbortError'})
    await vi.waitFor(async()=>{
      await expect(route({...request(),goal:'New request'},policy)).resolves.toEqual({status:'cancelled'})
    })
    expect(start).toHaveBeenCalledOnce()
  })
  it('keeps identical mission identifiers isolated between projects',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-original-projects-'));roots.push(root)
    const secondProject='parallax-abcdef0123456789abcdef0123456789'
    let release!:()=>void
    const gate=new Promise<void>(resolve=>{release=resolve})
    const start=vi.fn(async(_request:unknown)=>{await gate;return {status:'cancelled' as const}})
    const route=createOriginalMissionStart({resolveState:async project=>({projectId:project,stateDir:join(root,project)}),start})
    const first=route(request(),policy)
    const second=route({...request(),project_id:secondProject},{...policy})
    try {
      await vi.waitFor(()=>expect(start).toHaveBeenCalledTimes(2),{timeout:3000})
    } finally {
      release()
    }
    await expect(Promise.all([first,second])).resolves.toEqual([{status:'cancelled'},{status:'cancelled'}])
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('coalesces identical starts and rejects conflicting concurrent payloads',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-original-route-'));roots.push(root)
    let release!:()=>void
    const gate=new Promise<void>(resolve=>{release=resolve})
    const start=vi.fn(async(_request:unknown,_id:string,_signal:AbortSignal,_binding:string,_key?:string)=>{await gate;return {status:'cancelled' as const}})
    const route=createOriginalMissionStart({resolveState:async()=>({projectId,stateDir:root}),start})
    const first=route(request(),policy)
    const retry=route(request(),policy)
    await expect(route({...request(),goal:'different'},policy)).rejects.toThrow(/conflict/)
    release()
    expect(await Promise.all([first,retry])).toEqual([{status:'cancelled'},{status:'cancelled'}])
    expect(start).toHaveBeenCalledTimes(1)
    expect(start.mock.calls[0]?.[4]).toMatch(/^[a-f0-9]{64}$/)
  })

  it('rejects a key already recorded for another mission before dispatch',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-original-route-'));roots.push(root)
    const {createHash}=await import('node:crypto')
    const hash=createHash('sha256').update('original-key-001').digest('hex')
    await new Dz23MissionIntentStore(root,projectId).prepare('mission-other','a'.repeat(64),hash)
    const start=vi.fn(async()=>({status:'cancelled' as const}))
    const route=createOriginalMissionStart({resolveState:async()=>({projectId,stateDir:root}),start})
    await expect(route(request(),policy)).rejects.toThrow(/conflict/)
    expect(start).not.toHaveBeenCalled()
  })
})
