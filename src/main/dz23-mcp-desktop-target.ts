import {defaultDesktopReceiptStore,type DesktopReceiptStore} from './dz23-mcp-desktop-target-receipts'

export type DesktopTargetId='claude_code'|'claude_desktop'|'codex'
export type DesktopTargetAction='connect'|'disconnect'
export type DesktopTargetActionInput={request_id:string;target_id:DesktopTargetId;action:DesktopTargetAction}
export type DesktopTargetActionResult={status:'connected'|'disconnected'|'already_connected'|'already_disconnected'|'not_installed'|'cancelled'|'busy'|'failed'|'unconfirmed';request_id:string;target_id:DesktopTargetId;action:DesktopTargetAction}

export interface Dz23McpDesktopTargetOptions {
  receiptStore?:DesktopReceiptStore
  getState(targetId:DesktopTargetId):Promise<{installed:boolean|null;connected:boolean}>
  connect(targetId:DesktopTargetId):Promise<unknown>
  disconnect(targetId:DesktopTargetId):Promise<unknown>
  confirm(action:DesktopTargetAction,targetId:DesktopTargetId):Promise<boolean>
}

function throwIfAborted(signal?:AbortSignal):void {
  if (signal?.aborted) {
    const error=new Error('Desktop target request was cancelled before its local change began')
    error.name='AbortError'
    throw error
  }
}

const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const TARGETS=new Set<DesktopTargetId>(['claude_code','claude_desktop','codex'])
const ACTIONS=new Set<DesktopTargetAction>(['connect','disconnect'])

/** Owner-confirmed control for the three local desktop inference destinations. */
export function createDz23McpDesktopTarget(options:Dz23McpDesktopTargetOptions) {
  let storePromise:Promise<DesktopReceiptStore>|undefined
  function store(){return storePromise??=options.receiptStore?Promise.resolve(options.receiptStore):defaultDesktopReceiptStore()}
  const inFlight=new Map<string,{input:DesktopTargetActionInput;promise:Promise<DesktopTargetActionResult>}>()
  const completed=new Map<string,{input:DesktopTargetActionInput;result:DesktopTargetActionResult}>()
  const targetLocks=new Map<DesktopTargetId,string>()

  function same(left:DesktopTargetActionInput,right:DesktopTargetActionInput) {
    return left.request_id===right.request_id&&left.target_id===right.target_id&&left.action===right.action
  }
  function result(input:DesktopTargetActionInput,status:DesktopTargetActionResult['status']):DesktopTargetActionResult {
    return {status,request_id:input.request_id,target_id:input.target_id,action:input.action}
  }
  function remember(input:DesktopTargetActionInput,value:DesktopTargetActionResult) {
    completed.set(input.request_id,{input,result:value})
    return value
  }
  async function run(input:DesktopTargetActionInput,signal?:AbortSignal):Promise<DesktopTargetActionResult> {
    let releaseWrite:(()=>void)|undefined
    try {
      throwIfAborted(signal)
      const journal=await store()
      const receipts=journal.list()
      const prior=receipts.find(item=>item.request_id.toLowerCase()===input.request_id.toLowerCase())
      if (prior&&(prior.target_id!==input.target_id||prior.action!==input.action)) throw new Error('desktop target request id is already bound')
      if (prior&&prior.state!=='pending') return remember(input,result(input,prior.state))
      // Reconcile pending writes using a fresh local postcondition. A mismatch
      // cannot prove that the earlier write never happened.
      for (const pending of receipts.filter(item=>item.target_id===input.target_id&&item.state==='pending')) {
        try {
          if (!journal.canReconcile(pending)) return result(input,prior?'unconfirmed':'busy')
          const state=await options.getState(input.target_id)
          throwIfAborted(signal)
          if (state.connected!==(pending.action==='connect')) return result(input,prior?'unconfirmed':'busy')
          const resolved=pending.action==='connect'?'connected':'disconnected'
          journal.reconcile(pending,resolved)
          if (prior?.request_id===pending.request_id) return remember(input,result(input,resolved))
        } catch (error) {
          if (signal?.aborted) throw error
          return result(input,prior?'unconfirmed':'busy')
        }
      }
      if (prior) return result(input,'unconfirmed')
      const before=await options.getState(input.target_id)
      throwIfAborted(signal)
      if (input.action==='connect'&&before.installed!==true) return remember(input,result(input,'not_installed'))
      if (input.action==='connect'&&before.connected) return remember(input,result(input,'already_connected'))
      if (input.action==='disconnect'&&!before.connected) return remember(input,result(input,'already_disconnected'))
      if (!await options.confirm(input.action,input.target_id)) return remember(input,result(input,'cancelled'))
      throwIfAborted(signal)
      const current=await options.getState(input.target_id)
      throwIfAborted(signal)
      if (input.action==='connect'&&(current.installed!==true||current.connected)) return remember(input,result(input,current.connected?'already_connected':'not_installed'))
      if (input.action==='disconnect'&&!current.connected) return remember(input,result(input,'already_disconnected'))
      throwIfAborted(signal)
      // Durable intent must exist before the side effect is dispatched.
      journal.begin(input)
      releaseWrite=()=>journal.release(input)
      let response:unknown
      try {
        response=await (input.action==='connect'?options.connect(input.target_id):options.disconnect(input.target_id))
      } catch {
        // The local write may have committed before its acknowledgement failed.
        return result(input,'unconfirmed')
      }
      if (!response||typeof response!=='object'||Array.isArray(response)||(response as Record<string,unknown>).ok!==true) return result(input,'unconfirmed')
      // A successful write response alone does not establish the resulting profile state.
      try {
        const after=await options.getState(input.target_id)
        if (after.connected!==(input.action==='connect')) return result(input,'unconfirmed')
        journal.finish(input,input.action==='connect'?'connected':'disconnected')
      } catch {
        return result(input,'unconfirmed')
      }
      return remember(input,result(input,input.action==='connect'?'connected':'disconnected'))
    } finally {
      releaseWrite?.()
      if (targetLocks.get(input.target_id)===input.request_id) targetLocks.delete(input.target_id)
      inFlight.delete(input.request_id)
    }
  }
  function execute(value:DesktopTargetActionInput,control?:{signal?:AbortSignal}):Promise<DesktopTargetActionResult> {
    throwIfAborted(control?.signal)
    if (!value||!ID.test(value.request_id)||!TARGETS.has(value.target_id)||!ACTIONS.has(value.action)) {
      return Promise.reject(new TypeError('invalid desktop target action request'))
    }
    // Bind consent, locks and receipts to the validated values even if the caller mutates its object.
    value={request_id:value.request_id.toLowerCase(),target_id:value.target_id,action:value.action}
    const active=inFlight.get(value.request_id)
    if (active) return same(active.input,value)?active.promise:Promise.reject(new Error('desktop target request id is already bound'))
    const prior=completed.get(value.request_id)
    if (prior) return same(prior.input,value)?Promise.resolve(prior.result):Promise.reject(new Error('desktop target request id is already bound'))
    if (targetLocks.has(value.target_id)) return Promise.resolve(result(value,'busy'))
    // Reserve receipt space before starting a write. An uncertain write must never
    // become eligible for replay merely because newer requests filled the cache.
    if (completed.size+inFlight.size>=256) {
      const evictable=[...completed].find(([,entry])=>entry.result.status!=='unconfirmed')
      if (!evictable) return Promise.resolve(result(value,'busy'))
      completed.delete(evictable[0])
    }
    targetLocks.set(value.target_id,value.request_id)
    const task=Promise.resolve().then(()=>run(value,control?.signal))
    inFlight.set(value.request_id,{input:value,promise:task})
    return task
  }
  return {execute}
}
