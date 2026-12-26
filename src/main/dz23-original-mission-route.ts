import { createHash } from 'node:crypto'
import { originalMissionPolicySchema, originalNativeSwarmPolicySchema } from '../shared/original-mission-policy'
import { validateNativeSwarm, type ValidatedNativeSwarm } from './dz23-native-swarm-consent'
import { validateDz23ProviderMissionStart, type Dz23ProviderMissionStartRequest } from './dz23-mission-consent'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'
import { missionStartIntentHash, stableJson } from './dz23-mission-runtime-session'
import { runOriginalMissionStart } from './dz23-original-mission-start'
import { SharedAbortableFlights } from './shared-abortable-flight'

type JobReceipt = {project_id:string;mission_id:string;job_id:string;job_status:string}
type Receipt = {status:'cancelled'} | ({status:'started'|'resumed'} & JobReceipt)

const jobStatuses=new Set(['queued','running','iteration_completed','retry_wait','awaiting_acceptance','completed','failed','failed_safe','cancelled','deadline_exceeded','resumed','paused','cancelling','superseded'])

function validateReceipt(receipt:Receipt, status:'started'|'resumed', projectId:string, missionId:string):Receipt {
  if (receipt?.status==='cancelled') return receipt
  if (!receipt || receipt.status!==status || receipt.project_id!==projectId || receipt.mission_id!==missionId ||
      typeof receipt.job_id!=='string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.job_id) ||
      typeof receipt.job_status!=='string' || !jobStatuses.has(receipt.job_status)) {
    throw new Error('Invalid native mission receipt; reconciliation required')
  }
  return receipt
}

export function createOriginalMissionStart(options:{
  resolveState(projectId:string):Promise<{projectId:string;stateDir:string}>
  start(request:unknown,missionId:string,signal:AbortSignal,binding:string,originalKeyHash?:string):Promise<Receipt>
  startSwarm?(request:ValidatedNativeSwarm,missionId:string,signal:AbortSignal,binding:string,originalKeyHash?:string):Promise<Receipt>
  resume?(projectId:string,missionId:string,expectedJobId:string,signal:AbortSignal,
    recovery:{request:Dz23ProviderMissionStartRequest;binding:string;keyHash:string}):Promise<Receipt>
}) {
  const bindings=new Map<string,string>()
  const flights=new SharedAbortableFlights<Receipt>()
  return async (input:unknown,rawPolicy:unknown,signal?:AbortSignal):Promise<Receipt> => {
    signal?.throwIfAborted()
    const nativeSwarm=!!rawPolicy && typeof rawPolicy==='object' && (rawPolicy as Record<string,unknown>).planWhenMissing==='native_swarm'
    const policy=nativeSwarm ? originalNativeSwarmPolicySchema.parse(rawPolicy) : originalMissionPolicySchema.parse(rawPolicy)
    if (!input || typeof input!=='object' || Array.isArray(input)) throw new TypeError('Invalid original mission')
    const original=input as Record<string,unknown>
    const projectId=original.project_id
    if (typeof projectId!=='string' || !/^parallax-[a-f0-9]{32}$/.test(projectId)) throw new TypeError('Registered project ID required')
    if (original.resume_plan !== undefined && typeof original.resume_plan !== 'boolean') throw new TypeError('Invalid resume_plan')
    const resuming=original.resume_plan===true
    const {resume_plan:_resume,...withoutResume}=original
    const startInput=resuming ? withoutResume : original
    if (nativeSwarm && resuming) throw new Error('Limited native swarm resume is unsupported; reconcile the original job')
    const dispatch = async (adapted:Dz23ProviderMissionStartRequest | ValidatedNativeSwarm) => {
      const hash=(value:unknown)=>createHash('sha256').update(stableJson([value,policy])).digest('hex')
      const binding=hash(startInput)
      const originalKey=original.idempotency_key as string|undefined
      const originalKeyHash=originalKey ? createHash('sha256').update(originalKey).digest('hex') : undefined
      const key= 'mission' in adapted ? adapted.mission.mission_id : adapted.mission_id
      const flightKey=`${projectId}:${key}:${resuming?'resume':'start'}`
      const prior=bindings.get(flightKey)
      if (prior && prior!==binding) throw new Error('mission idempotency conflict')
      bindings.set(flightKey,binding)
      return flights.run(flightKey,async flightSignal=>{
        const state=await options.resolveState(projectId)
        if (state.projectId!==projectId) throw new Error('Project identity changed')
        const validated='mission' in adapted ? adapted : validateDz23ProviderMissionStart(adapted)
        const store=new Dz23MissionIntentStore(state.stateDir,state.projectId)
        const keyOwner=originalKeyHash ? await store.getByOriginalKey(originalKeyHash) : null
        if (keyOwner && keyOwner.mission_id!==key) throw new Error('original idempotency key conflict')
        const intent=await store.get(key)
        if (intent) {
          const candidates=[binding]
          if (resuming) candidates.push(hash({...withoutResume,resume_plan:false}))
          const matched=candidates.find(candidate=>intent.idempotency_key_sha256===missionStartIntentHash(validated.mission,candidate,
            'mission' in adapted ? adapted.maxCalls : undefined))
          if (!matched) throw new Error('mission idempotency conflict')
          if (intent.phase!=='admitted' || !intent.job_id || !intent.job_status || intent.resume_pending) {
            throw new Error('Original mission start or resume is unresolved; reconcile before retry')
          }
          if (!resuming) return {status:'started',project_id:state.projectId,mission_id:key,job_id:intent.job_id,job_status:intent.job_status}
          if (!options.resume) throw new Error('Original plan resume requires a supported native resume route')
          flightSignal.throwIfAborted()
          await store.beginResume(key,intent.idempotency_key_sha256,intent.job_id)
          // A thrown or interrupted dispatch leaves the durable reservation for reconciliation.
          if ('mission' in adapted) throw new Error('Limited native swarm resume is unsupported')
          const result=validateReceipt(await options.resume(projectId,key,intent.job_id,flightSignal,
            {request:adapted,binding:matched,keyHash:intent.idempotency_key_sha256}),'resumed',projectId,key)
          if (result.status==='cancelled') {
            await store.finishResume(key,intent.idempotency_key_sha256,intent.job_id,null)
            return result
          }
          if (result.status!=='resumed' || result.project_id!==projectId || result.mission_id!==key) {
            throw new Error('Invalid native mission resume receipt; reconciliation required')
          }
          await store.finishResume(key,intent.idempotency_key_sha256,intent.job_id,result)
          return result
        }
        if (resuming) throw new Error('Original plan resume requires a persisted admitted intent for native resume')
        flightSignal.throwIfAborted()
        if ('mission' in adapted && !options.startSwarm) throw new Error('Native swarm executor is unavailable')
        const receipt= 'mission' in adapted
          ? await options.startSwarm!(adapted,key,flightSignal,binding,originalKeyHash)
          : await options.start(adapted,key,flightSignal,binding,originalKeyHash)
        return validateReceipt(receipt,'started',projectId,key)
      },signal,()=>{ if (bindings.get(flightKey)===binding) bindings.delete(flightKey) })
    }
    if (nativeSwarm) return dispatch(validateNativeSwarm(startInput,policy))
    return runOriginalMissionStart(startInput,{...originalMissionPolicySchema.parse(policy),projectId},dispatch)
  }
}
