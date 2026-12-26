export type BridgeResultView={id:string;content:string;kind:'read'|'export'}

/** Only accept content for the requested result. Export must be explicitly prepared. */
export function resolveBridgeResultView(response:unknown,id:string,kind:BridgeResultView['kind']):BridgeResultView|null {
  if(!response||typeof response!=='object'||Array.isArray(response)) throw new Error('Resposta de resultado inválida.')
  const value=response as {ok?:unknown;cancelled?:unknown;result?:unknown;error?:unknown}
  if(value.cancelled===true) return null
  if(value.ok!==true) throw new Error(typeof value.error==='string'?value.error:'Operação não concluída.')
  if(!value.result||typeof value.result!=='object'||Array.isArray(value.result)) throw new Error('Resposta de resultado inválida.')
  const result=value.result as {id?:unknown;content?:unknown}
  if(result.id!==id||typeof result.content!=='string'||new TextEncoder().encode(result.content).length>262144) throw new Error('Resposta de resultado inválida.')
  return {id,content:result.content,kind}
}
