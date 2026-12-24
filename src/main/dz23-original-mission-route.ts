import { createHash } from 'node:crypto'
import { originalMissionPolicySchema } from '../shared/original-mission-policy'
import { validateDz23ProviderMissionStart, type Dz23ProviderMissionStartRequest } from './dz23-mission-consent'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'
import { missionStartIntentHash, stableJson } from './dz23-mission-runtime-session'
import { runOriginalMissionStart } from './dz23-original-mission-start'
import { SharedAbortableFlights } from './shared-abortable-flight'

type Receipt = {status:'cancelled'} | {status:'started';project_id:string;mission_id:string;job_id:string;job_status:string}

export function createOriginalMissionStart(options:{
  resolveState(projectId:string):Promise<{projectId:string;stateDir:string}>
  start(request:unknown,missionId:string,signal:AbortSignal,binding:string,originalKeyHash?:string):Promise<Receipt>
}) {
  const bindings=new Map<string,string>()
  const flights=new SharedAbortableFlights<Receipt>()
  return async (input:unknown,rawPolicy:unknown,signal?:AbortSignal):Promise<Receipt> => {
    signal?.throwIfAborted()
    const policy=originalMissionPolicySchema.parse(rawPolicy)
    if (!input || typeof input!=='object' || Array.isArray(input)) throw new TypeError('Invalid original mission')
    const projectId=(input as Record<string,unknown>).project_id
    if (typeof projectId!=='string' || !/^parallax-[a-f0-9]{32}$/.test(projectId)) throw new TypeError('Registered project ID required')
    return runOriginalMissionStart(input,{...policy,projectId}, async (adapted:Dz23ProviderMissionStartRequest) => {
      const binding=createHash('sha256').update(stableJson([input,policy])).digest('hex')
      const originalKey=(input as Record<string,unknown>).idempotency_key as string|undefined
      const originalKeyHash=originalKey ? createHash('sha256').update(originalKey).digest('hex') : undefined
      const key=adapted.mission_id
      const flightKey=`${projectId}:${key}`
      const prior=bindings.get(flightKey)
      if (prior && prior!==binding) throw new Error('mission idempotency conflict')
      bindings.set(flightKey,binding)
      return flights.run(flightKey,async flightSignal=>{
        try {
          const state=await options.resolveState(projectId)
          if (state.projectId!==projectId) throw new Error('Project identity changed')
          const validated=validateDz23ProviderMissionStart(adapted)
          const store=new Dz23MissionIntentStore(state.stateDir,state.projectId)
          const keyOwner=originalKeyHash ? await store.getByOriginalKey(originalKeyHash) : null
          if (keyOwner && keyOwner.mission_id!==key) throw new Error('original idempotency key conflict')
          const intent=await store.get(key)
          if (intent) {
            if (intent.idempotency_key_sha256!==missionStartIntentHash(validated.mission,binding)) throw new Error('mission idempotency conflict')
            if (intent.phase!=='admitted' || !intent.job_id || !intent.job_status) throw new Error('Original mission start is unresolved; reconcile before retry')
            return {status:'started',project_id:state.projectId,mission_id:key,job_id:intent.job_id,job_status:intent.job_status}
          }
          flightSignal.throwIfAborted()
          return await options.start(adapted,key,flightSignal,binding,originalKeyHash)
        } finally {
          if (bindings.get(flightKey)===binding) bindings.delete(flightKey)
        }
      },signal)
    })
  }
}
