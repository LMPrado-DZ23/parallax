type TaskResultCall=(method:'results_save',...args:unknown[])=>Promise<unknown>

/** Explicit user submission only. Never enables storage or retries a write. */
export async function saveBridgeTaskResult(call:TaskResultCall,enabled:boolean,jobId:string,agent:string,content:string):Promise<'saved'|'cancelled'> {
  if(!enabled) throw new Error('Ative o armazenamento de resultados nas configurações.')
  if(!/^[a-zA-Z0-9_-]{1,120}$/.test(jobId)||!agent.trim()||agent.length>60||!content.trim()||new TextEncoder().encode(content).length>262144) {
    throw new Error('Informe um ID de tarefa válido, um agente e conteúdo de até 256 KiB.')
  }
  const response=await call('results_save',jobId,agent.trim(),content) as {ok?:unknown;cancelled?:unknown;error?:unknown;result?:{id?:unknown}}|null
  if(response?.cancelled===true) return 'cancelled'
  if(response?.ok!==true||typeof response.result?.id!=='string'||!/^[a-f0-9]{16}$/.test(response.result.id)) {
    throw new Error(typeof response?.error==='string'?response.error:'O armazenamento do resultado não foi confirmado.')
  }
  return 'saved'
}
