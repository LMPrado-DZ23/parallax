import { describe, expect, it } from 'vitest'
import { createDz23McpProviderOAuth } from './dz23-mcp-provider-oauth'

const request='8ac2a930-9b4a-4e74-994b-300f376982eb'

function controller(overrides:Partial<Parameters<typeof createDz23McpProviderOAuth>[0]>={}) {
  const pendingByProvider=new Map<string,string>()
  const calls:string[]=[]
  const value=createDz23McpProviderOAuth({pendingByProvider,
    getProvider:async()=>({auth_type:'oauth',auth:{connected:false}}),
    beginOAuth:async name=>{calls.push(`begin:${name}`);return {ok:true,state:'opaque-state',source:'codex',url:'https://auth.example/validated'}},
    cancelOAuth:async state=>{calls.push(`cancel:${state}`);return {ok:true}},
    validateAuthorizationUrl:(_source,url)=>url,
    openExternal:async url=>{calls.push(`open:${url}`)},
    confirm:async()=>{calls.push('confirm');return true},
    ...overrides,
  })
  return {value,pendingByProvider,calls}
}

describe('MCP provider OAuth consent controller',()=>{
  it('preserves cancellation ownership when the sidecar does not confirm cancellation',async()=>{
    let confirmed=false
    const {value,pendingByProvider}=controller({cancelOAuth:async()=>confirmed?{ok:true}:{ok:false}})
    await value.begin({request_id:request,provider_name:'OpenAI'})
    await expect(value.cancel({request_id:request,provider_name:'OpenAI'})).rejects.toThrow(/not confirmed/)
    expect(pendingByProvider.get('OpenAI')).toBe('opaque-state')
    confirmed=true
    await expect(value.cancel({request_id:request,provider_name:'OpenAI'})).resolves.toMatchObject({status:'cancelled'})
    expect(pendingByProvider.has('OpenAI')).toBe(false)
  })

  it('rejects a different provider reusing an in-flight request id for begin or cancel',async()=>{
    let entered!:()=>void
    let approve!:(value:boolean)=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const confirmation=new Promise<boolean>(resolve=>{approve=resolve})
    const {value,calls}=controller({confirm:async action=>{
      if (action==='begin') {entered();return confirmation}
      return true
    }})
    const start=value.begin({request_id:request,provider_name:'OpenAI'})
    await reached
    await expect(value.begin({request_id:request,provider_name:'Gemini'})).rejects.toThrow('already bound')
    await expect(value.cancel({request_id:request,provider_name:'Gemini'})).rejects.toThrow('already bound')
    approve(true)
    await expect(start).resolves.toMatchObject({status:'started',provider_name:'OpenAI'})
    expect(calls).not.toContain('begin:Gemini')
  })

  it('requires approval, hides URL and OAuth state, and makes the same request idempotent',async()=>{
    const {value,pendingByProvider,calls}=controller()
    const started=await value.begin({request_id:request,provider_name:'OpenAI'})
    const retry=await value.begin({request_id:request,provider_name:'OpenAI'})
    expect(started).toEqual({status:'started',provider_name:'OpenAI',request_id:request,source:'codex',cancelable:true})
    expect(retry).toEqual(started)
    expect(pendingByProvider.get('OpenAI')).toBe('opaque-state')
    expect(calls).toEqual(['confirm','begin:OpenAI','open:https://auth.example/validated'])
    expect(JSON.stringify(started)).not.toContain('opaque-state')
    expect(JSON.stringify(started)).not.toContain('https://')
  })

  it('does not start an unapproved or non-OAuth provider flow',async()=>{
    const deniedConfirm:string[]=[]
    const denied=controller({confirm:async action=>{deniedConfirm.push(action);return false}})
    await expect(denied.value.begin({request_id:request,provider_name:'OpenAI'})).resolves.toMatchObject({status:'cancelled'})
    expect(deniedConfirm).toEqual(['begin'])
    const api=controller({getProvider:async()=>({auth_type:'api_key'})})
    await expect(api.value.begin({request_id:request,provider_name:'Custom'})).resolves.toMatchObject({status:'not_pending'})
    expect(api.calls).toEqual([])
  })

  it('does not relaunch an existing provider login and requires confirmation to cancel',async()=>{
    const {value,pendingByProvider,calls}=controller()
    await value.begin({request_id:request,provider_name:'OpenAI'})
    await expect(value.begin({request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',provider_name:'OpenAI'})).resolves.toMatchObject({status:'already_pending',cancelable:false})
    const canceled=await value.cancel({request_id:request,provider_name:'OpenAI'})
    expect(canceled).toMatchObject({status:'cancelled'})
    expect(pendingByProvider.has('OpenAI')).toBe(false)
    expect(calls.at(-1)).toBe('cancel:opaque-state')
  })

  it('binds already-pending responses to their request id and does not grant cancellation ownership',async()=>{
    const {value,pendingByProvider,calls}=controller()
    pendingByProvider.set('OpenAI','existing-state')
    const other='8ac2a930-9b4a-4e74-994b-300f376982ec'
    const first=await value.begin({request_id:other,provider_name:'OpenAI'})
    pendingByProvider.delete('OpenAI')
    const retry=await value.begin({request_id:other,provider_name:'OpenAI'})
    const cancel=await value.cancel({request_id:other,provider_name:'OpenAI'})
    expect(first).toEqual({status:'already_pending',provider_name:'OpenAI',request_id:other,cancelable:false})
    expect(retry).toEqual(first)
    expect(cancel).toEqual(first)
    expect(calls).toEqual([])
  })

  it('serializes repeated cancellation requests for one OAuth request id',async()=>{
    const {value,calls}=controller()
    await value.begin({request_id:request,provider_name:'OpenAI'})
    const [first,second]=await Promise.all([
      value.cancel({request_id:request,provider_name:'OpenAI'}),
      value.cancel({request_id:request,provider_name:'OpenAI'}),
    ])
    expect(first).toEqual(second)
    expect(calls.filter(item=>item==='cancel:opaque-state')).toHaveLength(1)
    expect(calls.filter(item=>item==='confirm')).toHaveLength(2)
  })

  it('reserves a provider before awaiting owner confirmation',async()=>{
    let entered!:()=>void
    let approve!:(value:boolean)=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const confirmation=new Promise<boolean>(resolve=>{approve=resolve})
    const confirms:string[]=[]
    const {value,calls}=controller({confirm:async action=>{confirms.push(action);entered();return confirmation}})
    const start=value.begin({request_id:request,provider_name:'OpenAI'})
    await reached
    await expect(value.begin({request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',provider_name:'OpenAI'})).resolves.toMatchObject({status:'already_pending',cancelable:false})
    approve(true)
    await start
    expect(confirms).toEqual(['begin'])
    expect(calls.filter(item=>item==='begin:OpenAI')).toHaveLength(1)
  })

  it('waits for an in-flight begin before attempting owner-confirmed cancellation',async()=>{
    let entered!:()=>void
    let approve!:(value:boolean)=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const confirmation=new Promise<boolean>(resolve=>{approve=resolve})
    const calls:string[]=[]
    const {value}=controller({confirm:async action=>{
      calls.push(`confirm:${action}`)
      if (action==='begin') {entered();return confirmation}
      return true
    }})
    const start=value.begin({request_id:request,provider_name:'OpenAI'})
    await reached
    let settled=false
    const cancel=value.cancel({request_id:request,provider_name:'OpenAI'}).then(result=>{settled=true;return result})
    await Promise.resolve()
    expect(settled).toBe(false)
    approve(true)
    await expect(start).resolves.toMatchObject({status:'started'})
    await expect(cancel).resolves.toMatchObject({status:'cancelled'})
    expect(calls).toEqual(['confirm:begin','confirm:cancel'])
  })

  it('keeps cancellation pending when the owner declines the native prompt',async()=>{
    const {value}=controller()
    await value.begin({request_id:request,provider_name:'OpenAI'})
    const cancel=controller({confirm:async action=>action==='begin'})
    await cancel.value.begin({request_id:request,provider_name:'OpenAI'})
    await expect(cancel.value.cancel({request_id:request,provider_name:'OpenAI'})).resolves.toMatchObject({status:'cancel_not_confirmed'})
    expect(cancel.calls).not.toContain('cancel:opaque-state')
    expect(cancel.pendingByProvider.get('OpenAI')).toBe('opaque-state')
  })

  it('checks connected state and rejects a request id rebound to a different provider',async()=>{
    const {value}=controller({getProvider:async()=>({auth_type:'oauth',auth:{connected:true}})})
    await expect(value.begin({request_id:request,provider_name:'OpenAI'})).resolves.toMatchObject({status:'already_connected'})
    await expect(value.begin({request_id:request,provider_name:'Claude'})).rejects.toThrow('already bound')
  })

  it('does not begin OAuth after cancellation while owner confirmation is open',async()=>{
    let release!:(approved:boolean)=>void
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const confirmation=new Promise<boolean>(resolve=>{release=resolve})
    const {value,calls}=controller({confirm:async()=>{entered();return confirmation}})
    const abort=new AbortController()
    const pending=value.begin({request_id:request,provider_name:'OpenAI'},{signal:abort.signal})
    await reached
    abort.abort()
    release(true)
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(calls).not.toContain('begin:OpenAI')
  })

  it('does not cancel an OAuth flow after cancellation while owner confirmation is open',async()=>{
    let release!:(approved:boolean)=>void
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const confirmation=new Promise<boolean>(resolve=>{release=resolve})
    const {value,calls}=controller({confirm:async action=>{
      if (action==='cancel') {entered();return confirmation}
      return true
    }})
    await value.begin({request_id:request,provider_name:'OpenAI'})
    const abort=new AbortController()
    const pending=value.cancel({request_id:request,provider_name:'OpenAI'},{signal:abort.signal})
    await reached
    abort.abort()
    release(true)
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(calls).not.toContain('cancel:opaque-state')
  })
})
