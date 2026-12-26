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
