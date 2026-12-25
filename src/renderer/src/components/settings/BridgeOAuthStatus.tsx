import {useState} from 'react'
import {Button} from '../ui'

type StatusCall=(method:'oauth_status',name:string)=>Promise<unknown>
export type OAuthSessionStatus={connected:boolean;expired:boolean;mode:'parallax'|'cli-consented'|null}

/** Project only the fields needed for display from the local status response. */
export async function readBridgeOAuthStatus(call:StatusCall,name:string):Promise<OAuthSessionStatus> {
  const response=await call('oauth_status',name)
  if (!response||typeof response!=='object'||Array.isArray(response)) throw new Error('Resposta de sessão inválida.')
  const value=response as {ok?:unknown;auth?:unknown}
  if(value.ok!==true||!value.auth||typeof value.auth!=='object'||Array.isArray(value.auth)) throw new Error('Não foi possível consultar a sessão OAuth.')
  const auth=value.auth as Record<string,unknown>
  if(auth.kind!=='oauth'||typeof auth.connected!=='boolean'||(auth.expired!==undefined&&typeof auth.expired!=='boolean')) throw new Error('Resposta de sessão inválida.')
  return {connected:auth.connected,expired:auth.expired===true,mode:auth.credential_mode==='parallax'||auth.credential_mode==='cli-consented'?auth.credential_mode:null}
}

export function BridgeOAuthStatus({name,call,disabled}:{name:string;call:StatusCall;disabled:boolean}) {
  const [loading,setLoading]=useState(false)
  const [status,setStatus]=useState<OAuthSessionStatus|null>(null)
  const [error,setError]=useState<string|null>(null)
  async function refresh() {
    if(loading||disabled) return
    setLoading(true);setError(null);setStatus(null)
    try {setStatus(await readBridgeOAuthStatus(call,name))}
    catch {setError('Falha ao consultar a sessão OAuth. Tente novamente.')}
    finally {setLoading(false)}
  }
  return <>
    <Button type="button" variant="secondary" disabled={disabled||loading} onClick={()=>void refresh()}>
      {loading?'Consultando…':'Consultar sessão OAuth'}
    </Button>
    {status&&<span role="status" className="basis-full text-xs text-muted">Sessão consultada · {status.connected?(status.expired?'expirada':'conectada'):'desconectada'}{status.mode?` · ${status.mode==='parallax'?'Parallax':'CLI autorizada'}`:''}</span>}
    {error&&<span role="alert" className="basis-full text-xs text-danger">{error}</span>}
  </>
}
