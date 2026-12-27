type OAuthStatus = 'started' | 'already_pending' | 'already_connected' | 'cancelled' | 'cancel_not_confirmed' | 'not_pending'
type OAuthResult = {status:OAuthStatus;provider_name:string;request_id?:string;source?:string;cancelable?:boolean}
type OAuthProvider = {auth_type?:unknown;auth?:unknown}

export interface Dz23McpProviderOAuthOptions {
  pendingByProvider: Map<string,string>
  getProvider(name:string):Promise<OAuthProvider | null>
  beginOAuth(name:string):Promise<unknown>
  cancelOAuth(state:string):Promise<unknown>
  validateAuthorizationUrl(source:string,url:string):string
  openExternal(url:string):Promise<unknown>
  confirm(action:'begin'|'cancel',providerName:string):Promise<boolean>
}

const REQUEST_ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const SOURCE=/^(codex|claude|gemini)$/

function throwIfAborted(signal?:AbortSignal):void {
  if (signal?.aborted) {
    const error=new Error('OAuth request was cancelled before its local action began')
    error.name='AbortError'
    throw error
  }
}

/** Owner-confirmed MCP control for the existing local OAuth/PKCE flow. Secrets stay in the sidecar. */
export function createDz23McpProviderOAuth(options:Dz23McpProviderOAuthOptions) {
  const requests=new Map<string,{provider_name:string;result:OAuthResult;active:boolean;oauth_state?:string}>()
  const inFlightByRequest=new Map<string,{providerName:string;task:Promise<OAuthResult>}>()
  const inFlightCancel=new Map<string,{providerName:string;task:Promise<OAuthResult>}>()
  const inFlightByProvider=new Set<string>()

  function remember(id:string,record:{provider_name:string;result:OAuthResult;active:boolean;oauth_state?:string}) {
    if (requests.size>=256) {
      const terminal=[...requests].find(([,item])=>!item.active)
      if (terminal) requests.delete(terminal[0])
      else throw new Error('Too many pending OAuth requests')
    }
    requests.set(id,record)
  }

  function terminal(id:string,providerName:string,status:OAuthStatus):OAuthResult {
    const result:OAuthResult={status,provider_name:providerName,request_id:id}
    remember(id,{provider_name:providerName,result,active:false})
    return result
  }

  function alreadyPending(id:string,providerName:string):OAuthResult {
    const result:OAuthResult={status:'already_pending',provider_name:providerName,request_id:id,cancelable:false}
    remember(id,{provider_name:providerName,result,active:false})
    return result
  }

  function begin(input:{request_id:string;provider_name:string},control?:{signal?:AbortSignal}):Promise<OAuthResult> {
    const signal=control?.signal
    try { throwIfAborted(signal) } catch (error) { return Promise.reject(error) }
    if (!input || !REQUEST_ID.test(input.request_id) || typeof input.provider_name!=='string'
        || !input.provider_name.trim() || input.provider_name.length>100 || /[\0\r\n]/.test(input.provider_name)) {
      return Promise.reject(new TypeError('invalid MCP OAuth begin request'))
    }
    const existing=inFlightByRequest.get(input.request_id)
    if (existing) return existing.providerName===input.provider_name ? existing.task
      : Promise.reject(new Error('OAuth request id is already bound to another provider'))
    const previous=requests.get(input.request_id)
    if (previous) return previous.provider_name===input.provider_name
      ? Promise.resolve(previous.result) : Promise.reject(new Error('OAuth request id is already bound to another provider'))
    if (inFlightByProvider.has(input.provider_name)) return Promise.resolve(alreadyPending(input.request_id,input.provider_name))
    inFlightByProvider.add(input.provider_name)
    const task=(async():Promise<OAuthResult>=>{
      try {
        const provider=await options.getProvider(input.provider_name)
        throwIfAborted(signal)
        if (!provider || provider.auth_type!=='oauth') return terminal(input.request_id,input.provider_name,'not_pending')
        const auth=provider.auth&&typeof provider.auth==='object'&&!Array.isArray(provider.auth)?provider.auth as Record<string,unknown>:{}
        if (auth.connected===true) {
          const completedState=options.pendingByProvider.get(input.provider_name)
          if (completedState) options.pendingByProvider.delete(input.provider_name)
          for (const [requestId,pending] of requests) if (pending.provider_name===input.provider_name && pending.active && pending.result.source) {
            pending.active=false
            pending.result={status:'already_connected',provider_name:input.provider_name,request_id:requestId,source:pending.result.source}
          }
          return terminal(input.request_id,input.provider_name,'already_connected')
        }
        if (options.pendingByProvider.has(input.provider_name)) return alreadyPending(input.request_id,input.provider_name)
        if (!await options.confirm('begin',input.provider_name)) return terminal(input.request_id,input.provider_name,'cancelled')
        throwIfAborted(signal)
        const begun=await options.beginOAuth(input.provider_name)
        if (!begun || typeof begun!=='object' || Array.isArray(begun)) throw new Error('OAuth sidecar returned an invalid result')
        const response=begun as Record<string,unknown>
        if (signal?.aborted) {
          if (typeof response.state==='string' && response.state) await options.cancelOAuth(response.state).catch(()=>undefined)
          throwIfAborted(signal)
        }
        if (response.ok!==true || typeof response.state!=='string' || !response.state || response.state.length>256
            || typeof response.source!=='string' || !SOURCE.test(response.source) || typeof response.url!=='string') {
          if (typeof response.state==='string' && response.state) await options.cancelOAuth(response.state).catch(()=>undefined)
          throw new Error('OAuth sidecar returned an invalid result')
        }
        let url:string
        try { url=options.validateAuthorizationUrl(response.source,response.url) }
        catch (error) { await options.cancelOAuth(response.state).catch(()=>undefined); throw error }
        throwIfAborted(signal)
        options.pendingByProvider.set(input.provider_name,response.state)
        try {
          throwIfAborted(signal)
          await options.openExternal(url)
          throwIfAborted(signal)
        }
        catch (error) {
          if (options.pendingByProvider.get(input.provider_name)===response.state) options.pendingByProvider.delete(input.provider_name)
          await options.cancelOAuth(response.state).catch(()=>undefined)
          throw error
        }
        const result:OAuthResult={status:'started',provider_name:input.provider_name,request_id:input.request_id,source:response.source,cancelable:true}
        try { remember(input.request_id,{provider_name:input.provider_name,result,active:true,oauth_state:response.state}) }
        catch (error) {
          if (options.pendingByProvider.get(input.provider_name)===response.state) options.pendingByProvider.delete(input.provider_name)
          await options.cancelOAuth(response.state).catch(()=>undefined)
          throw error
        }
        return result
      } finally {
        inFlightByProvider.delete(input.provider_name)
        inFlightByRequest.delete(input.request_id)
      }
    })()
    inFlightByRequest.set(input.request_id,{providerName:input.provider_name,task})
    return task
  }

  function cancel(input:{request_id:string;provider_name:string},control?:{signal?:AbortSignal}):Promise<OAuthResult> {
    const signal=control?.signal
    try { throwIfAborted(signal) } catch (error) { return Promise.reject(error) }
    if (!input || !REQUEST_ID.test(input.request_id) || typeof input.provider_name!=='string'
        || !input.provider_name.trim() || input.provider_name.length>100 || /[\0\r\n]/.test(input.provider_name)) return Promise.reject(new TypeError('invalid MCP OAuth cancel request'))
    const inFlight=inFlightCancel.get(input.request_id)
    if (inFlight) return inFlight.providerName===input.provider_name ? inFlight.task
      : Promise.reject(new Error('OAuth request id is already bound to another provider'))
    const starting=inFlightByRequest.get(input.request_id)
    if (starting && starting.providerName!==input.provider_name) return Promise.reject(new Error('OAuth request id is already bound to another provider'))
    if (starting) return starting.task.then(result=>{
      throwIfAborted(signal)
      return result.status==='started'?cancel(input,control):Promise.resolve({
        status:result.status==='cancelled'?'cancelled':'not_pending',provider_name:input.provider_name,request_id:input.request_id,
      })
    })
    const record=requests.get(input.request_id)
    if (!record || record.provider_name!==input.provider_name) return Promise.resolve({status:'not_pending',provider_name:input.provider_name,request_id:input.request_id})
    if (!record.active) return Promise.resolve(record.result)
    const task=(async():Promise<OAuthResult>=>{
      try {
        const provider=await options.getProvider(input.provider_name)
        throwIfAborted(signal)
        const auth=provider?.auth&&typeof provider.auth==='object'&&!Array.isArray(provider.auth)?provider.auth as Record<string,unknown>:{}
        if (auth.connected===true) {
          if (record.oauth_state && options.pendingByProvider.get(input.provider_name)===record.oauth_state) options.pendingByProvider.delete(input.provider_name)
          record.active=false
          const result:OAuthResult={status:'already_connected',provider_name:input.provider_name,request_id:input.request_id,source:record.result.source}
          record.result=result
          return result
        }
        if (!await options.confirm('cancel',input.provider_name)) return {status:'cancel_not_confirmed',provider_name:input.provider_name,request_id:input.request_id}
        throwIfAborted(signal)
        const state=options.pendingByProvider.get(input.provider_name)
        if (!state || state!==record.oauth_state) {
          record.active=false
          const result:OAuthResult={status:'not_pending',provider_name:input.provider_name,request_id:input.request_id}
          record.result=result
          return result
        }
        throwIfAborted(signal)
        const cancellation=await options.cancelOAuth(state)
        if (!cancellation || typeof cancellation!=='object' || Array.isArray(cancellation)
            || (cancellation as Record<string,unknown>).ok!==true) {
          throw new Error('OAuth cancellation was not confirmed by the sidecar; retry or inspect the connection')
        }
        if (options.pendingByProvider.get(input.provider_name)===state) options.pendingByProvider.delete(input.provider_name)
        record.active=false
        const result:OAuthResult={status:'cancelled',provider_name:input.provider_name,request_id:input.request_id}
        record.result=result
        return result
      } finally { inFlightCancel.delete(input.request_id) }
    })()
    inFlightCancel.set(input.request_id,{providerName:input.provider_name,task})
    return task
  }

  return {begin,cancel}
}
