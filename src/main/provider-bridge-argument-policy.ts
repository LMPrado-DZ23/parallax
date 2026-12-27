/** IPC envelope limits. Operation-specific validation remains mandatory. */
export function validateProviderBridgeArgumentLimit(method:string,args:unknown):asserts args is unknown[] {
  const maxArgs=method==='results_save'?3:method==='fetch_models'||method==='test_provider'?4:2
  if(!Array.isArray(args)||args.length>maxArgs) throw new Error('Argumentos inválidos para a operação do gateway.')
}

export type ProviderBridgeResultSaveArgs=readonly [jobId:string,agent:string,content:string]

export function validateProviderBridgeResultSaveArgs(args:unknown):ProviderBridgeResultSaveArgs {
  validateProviderBridgeArgumentLimit('results_save',args)
  if(args.length!==3||typeof args[0]!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(args[0])||
    typeof args[1]!=='string'||!args[1].length||args[1].length>60||typeof args[2]!=='string'||
    !args[2].length||Buffer.byteLength(args[2],'utf8')>262144) throw new Error('Resultado inválido.')
  return [args[0],args[1],args[2]]
}

export type ResultSaveWindow={isDestroyed():boolean;webContents:unknown}

export async function saveConsentedProviderResult<TWindow extends ResultSaveWindow>(
  requestId:string,args:unknown,signal:AbortSignal,deps:{getTrustedWindow:()=>TWindow|null;
    confirm:(window:TWindow,jobId:string)=>Promise<boolean>;save:(...args:ProviderBridgeResultSaveArgs)=>Promise<unknown>},
) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)) throw new Error('Solicitação inválida.')
  const values=validateProviderBridgeResultSaveArgs(args)
  signal.throwIfAborted()
  const window=deps.getTrustedWindow()
  if (!window || window.isDestroyed()) throw new Error('Janela não autorizada.')
  if (await deps.confirm(window,values[0])!==true) return {request_id:requestId,status:'cancelled'}
  signal.throwIfAborted()
  if (deps.getTrustedWindow()!==window || window.isDestroyed()) throw new Error('Janela não autorizada.')
  const response=await deps.save(...values) as {ok?:boolean;result?:{id?:string}}|null
  if (response?.ok!==true || typeof response.result?.id!=='string' || !/^[a-f0-9]{16}$/.test(response.result.id)) throw new Error('Gravação não confirmada.')
  return {request_id:requestId,status:'saved',result_id:response.result.id}
}

export async function deleteConsentedProviderResult<TWindow extends ResultSaveWindow>(
  input:{request_id:string;result_id:string},signal:AbortSignal,deps:{getTrustedWindow:()=>TWindow|null;
    confirm:(window:TWindow,id:string)=>Promise<boolean>;deleteResult:(id:string)=>Promise<unknown>},
) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
      || !/^[a-f0-9]{16}$/.test(input.result_id)) throw new Error('Resultado inválido.')
  signal.throwIfAborted()
  const window=deps.getTrustedWindow()
  if (!window || window.isDestroyed()) throw new Error('Janela não autorizada.')
  if (await deps.confirm(window,input.result_id)!==true) return {request_id:input.request_id,status:'cancelled'}
  signal.throwIfAborted()
  if (deps.getTrustedWindow()!==window || window.isDestroyed()) throw new Error('Janela não autorizada.')
  const result=await deps.deleteResult(input.result_id) as {ok?:boolean}|null
  if (result?.ok!==true) throw new Error('Stored result deletion was not confirmed')
  return {request_id:input.request_id,result_id:input.result_id,status:'deleted'}
}

/** Project only bounded result metadata; never disclose stored content or paths. */
export function publicStoredResultList(value:unknown) {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Invalid result list')
  const result=value as Record<string,unknown>
  if (result.ok!==true || typeof result.enabled!=='boolean' || !Array.isArray(result.items)
      || result.items.length>10000) throw new Error('Invalid result list')
  const items=result.items.slice(0,100).map(raw=>{
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw new Error('Invalid result metadata')
    const item=raw as Record<string,unknown>
    if (typeof item.id!=='string' || !/^[a-f0-9]{16}$/.test(item.id) || typeof item.job_id!=='string' || item.job_id.length>120
        || typeof item.agent!=='string' || item.agent.length>60 || !Number.isSafeInteger(item.bytes) || Number(item.bytes)<0
        || typeof item.created_at!=='number' || !Number.isFinite(item.created_at)) throw new Error('Invalid result metadata')
    return {id:item.id,job_id:item.job_id,agent:item.agent,bytes:item.bytes,created_at:item.created_at}
  })
  return {enabled:result.enabled,items,truncated:result.truncated===true || result.items.length>items.length}
}

/** Confirm access to exactly one stored result and recheck the window after the dialog. */
export async function readConsentedProviderResult<TWindow extends ResultSaveWindow>(
  input:{request_id:string;result_id:string}, signal:AbortSignal, deps:{
    getTrustedWindow:()=>TWindow|null
    confirm:(window:TWindow,resultId:string)=>Promise<boolean>
    read:(id:string)=>Promise<unknown>
  },
) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.request_id)
      || !/^[a-f0-9]{16}$/.test(input.result_id)) throw new Error('Resultado inválido.')
  signal.throwIfAborted()
  const window=deps.getTrustedWindow()
  if (!window || window.isDestroyed()) throw new Error('Janela não autorizada.')
  if (await deps.confirm(window,input.result_id)!==true) return {request_id:input.request_id,status:'cancelled'}
  signal.throwIfAborted()
  if (deps.getTrustedWindow()!==window || window.isDestroyed()) throw new Error('Janela não autorizada.')
  const response=await deps.read(input.result_id) as {ok?:boolean;result?:{id?:string;content?:string}}|null
  signal.throwIfAborted()
  if (!response?.ok || response.result?.id!==input.result_id || typeof response.result.content!=='string'
      || Buffer.byteLength(response.result.content,'utf8')>262144) throw new Error('Stored result unavailable')
  return {request_id:input.request_id,status:'read',result_id:input.result_id,content:response.result.content}
}

/** Export returns redacted content to the requesting MCP client, without writing a file. */
export async function exportConsentedProviderResult<TWindow extends ResultSaveWindow>(
  input:{request_id:string;result_id:string},signal:AbortSignal,deps:{
    getTrustedWindow:()=>TWindow|null
    confirm:(window:TWindow,id:string)=>Promise<boolean>
    exportResult:(id:string)=>Promise<unknown>
  },
) {
  const receipt=await readConsentedProviderResult(input,signal,{getTrustedWindow:deps.getTrustedWindow,
    confirm:deps.confirm,read:deps.exportResult})
  return receipt.status==='read'?{...receipt,status:'exported'}:receipt
}

/** Bind validation and native consent to the exact request before dispatch. */
export async function runProviderBridgeResultSaveIpc<TWindow extends ResultSaveWindow>(
  sender:unknown,args:unknown,deps:{
    getTrustedWindow:()=>TWindow|null
    confirm:(window:TWindow)=>Promise<boolean>
    save:(...args:ProviderBridgeResultSaveArgs)=>Promise<unknown>
  },
):Promise<unknown> {
  const values=validateProviderBridgeResultSaveArgs(args)
  const window=deps.getTrustedWindow()
  if(!window||window.isDestroyed()||sender!==window.webContents) throw new Error('Janela não autorizada.')
  if(await deps.confirm(window)!==true) return {ok:false,cancelled:true}
  const current=deps.getTrustedWindow()
  if(current!==window||window.isDestroyed()||sender!==window.webContents) throw new Error('Janela não autorizada.')
  return deps.save(...values)
}
