import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nativeSwarmConsent, validateNativeSwarm } from './dz23-native-swarm-consent'
import { createOriginalMissionStart } from './dz23-original-mission-route'
import { Dz23MissionRuntimeSession, missionStartIntentHash } from './dz23-mission-runtime-session'

const project = 'parallax-0123456789abcdef0123456789abcdef'
const request = {project_id:project,mission_id:'mission-one',goal:'Inspect project',roles:['security','qa'],
  routing_strategy:'provider_diversity',max_iterations:4,idempotency_key:'original-key-001'}
const policy = {planWhenMissing:'native_swarm',targets:[
  {providerId:'openai',model:'worker',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:1,outputPricePerMillionUsd:2},
  {providerId:'anthropic',model:'reviewer',baseURL:'https://api.anthropic.com/v1',authSource:'oauth',inputPricePerMillionUsd:3,outputPricePerMillionUsd:4},
],dailyLimitUsd:0.1,callLimitUsd:0.05,maxCalls:8}
const roots:string[] = []
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true})))})

describe('native swarm opt-in',()=>{
  it('discloses complete goals and destinations and describes queued recovery',()=>{
    const goal='Inspect '.repeat(100)+'final goal detail'
    const baseURL='https://api.openai.com/v1/'+'a'.repeat(180)
    const validated=validateNativeSwarm({...request,goal},{...policy,targets:[{...policy.targets[0],baseURL},policy.targets[1]]})
    const detail=nativeSwarmConsent(validated).detail
    expect(detail).toContain(goal)
    expect(detail).toContain(baseURL)
    expect(detail).toContain('pode ser recuperada automaticamente')
    expect(detail).toContain('permanece bloqueada')
  })
  it.each(['mission:one','mission.','mission:'])('rejects incompatible mission ID %s',mission_id=>{
    expect(()=>validateNativeSwarm({...request,mission_id},policy)).toThrow()
  })
  it('discloses the pool, roles, strategy and limits without creating a plan',()=>{
    const validated=validateNativeSwarm(request,policy)
    expect(validated.mission).toMatchObject({roles:request.roles,routing_strategy:'provider_diversity',max_iterations:4})
    expect(validated.mission).not.toHaveProperty('plan')
    expect(validated.mission).not.toHaveProperty('idempotency_key')
    const disclosure=nativeSwarmConsent(validated).detail
    for (const text of ['openai:worker','anthropic:reviewer','security, qa','provider_diversity','8 chamadas','4']) expect(disclosure).toContain(text)
  })
  it('rejects plans, resume, invalid limits and policy pins',()=>{
    for (const input of [{...request,plan:{nodes:[]}}, {...request,resume_plan:true}, {...request,max_iterations:21}, {...request,roles:['worker']}]) {
      expect(()=>validateNativeSwarm(input,policy)).toThrow()
    }
    expect(()=>validateNativeSwarm(request,{...policy,maxCalls:0})).toThrow()
    expect(()=>validateNativeSwarm(request,{...policy,targetByNode:{work:'openai:worker'}})).toThrow()
  })
  it('binds the call limit into the durable identity',()=>{
    const {mission}=validateNativeSwarm(request,policy)
    expect(missionStartIntentHash(mission,'binding',8)).not.toBe(missionStartIntentHash(mission,'binding',9))
  })
  it('routes only the explicit opt-in and rejects resume before starting',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-swarm-route-'));roots.push(root)
    const start=vi.fn(async()=>({status:'cancelled' as const}))
    const startSwarm=vi.fn(async()=>({status:'cancelled' as const}))
    const route=createOriginalMissionStart({resolveState:async()=>({projectId:project,stateDir:root}),start,startSwarm})
    await expect(route(request,policy)).resolves.toEqual({status:'cancelled'})
    expect(startSwarm).toHaveBeenCalledOnce()
    expect(startSwarm.mock.calls[0]).toBeDefined()
    expect(start).not.toHaveBeenCalled()
    await expect(route({...request,resume_plan:true},policy)).rejects.toThrow(/resume/)
    expect(startSwarm).toHaveBeenCalledOnce()
  })
  it('forwards the bounded swarm to the native session and refuses resume',async()=>{
    const validated=validateNativeSwarm(request,policy)
    const call=vi.fn(async(_name:string,_args:Record<string,unknown>)=>({project_id:project,mission_id:request.mission_id,
      job_id:`job-${'1'.repeat(36)}`,lease_token:'a'.repeat(32),status:'queued'}))
    const session=Object.assign(Object.create(Dz23MissionRuntimeSession.prototype),{
      options:{projectId:project,allowNativeSwarm:true,missionMaxCalls:validated.maxCalls,missionBudget:validated.budget,
        providerGateway:{routes:validated.targets.map(t=>({providerId:t.providerId,models:[t.model]}))}},
      queue:Promise.resolve(),jobs:new Map(),closed:false,ensureStarted:vi.fn(async()=>{}),call,
      intentStore:{prepare:vi.fn(async()=>({phase:'prepared'})),admit:vi.fn(async()=>{})},
    }) as Dz23MissionRuntimeSession
    await session.startMission(validated.mission,()=>true,'binding')
    expect(call).toHaveBeenCalledWith('mission_start',expect.objectContaining({project_id:project,
      roles:['security','qa'],routing_strategy:'provider_diversity',max_iterations:4,max_calls:8,
      idempotency_key:expect.stringMatching(/^parallax-[a-f0-9]{64}$/)}))
    expect(call.mock.calls[0]?.[0]).toBe('mission_start')
    await expect(session.resume('job-test')).rejects.toThrow(/swarm resume/)
    await expect(session.resumePersisted('job-test',validated.mission,'binding',8)).rejects.toThrow(/swarm resume/)
  })
})
