import {describe,expect,it,vi} from 'vitest'
import {runProviderBridgeResultSaveIpc,validateProviderBridgeArgumentLimit,validateProviderBridgeResultSaveArgs,readConsentedProviderResult,publicStoredResultList,deleteConsentedProviderResult,saveConsentedProviderResult} from './provider-bridge-argument-policy'

it('deletes one result only after confirmation for the same trusted window',async()=>{
  const input={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',result_id:'a'.repeat(16)}
  const window={isDestroyed:()=>false,webContents:{}}
  const deleteResult=vi.fn(async()=>({ok:true}))
  const signal=new AbortController().signal
  await expect(deleteConsentedProviderResult(input,signal,{getTrustedWindow:()=>window,confirm:async()=>false,deleteResult}))
    .resolves.toMatchObject({status:'cancelled'})
  await expect(deleteConsentedProviderResult(input,signal,{getTrustedWindow:()=>({...window}),confirm:async()=>true,deleteResult})).rejects.toThrow('autorizada')
  expect(deleteResult).not.toHaveBeenCalled()
  await expect(deleteConsentedProviderResult(input,signal,{getTrustedWindow:()=>window,confirm:async()=>true,deleteResult}))
    .resolves.toEqual({...input,status:'deleted'})
  expect(deleteResult).toHaveBeenCalledExactlyOnceWith(input.result_id)
})

it('projects bounded result metadata without content or paths',()=>{
  const item={id:'a'.repeat(16),job_id:'job',agent:'agent',bytes:5,created_at:123,content:'private'}
  const result=publicStoredResultList({ok:true,enabled:true,db:'private path',items:Array(101).fill(item)})
  expect(result.items).toHaveLength(100)
  expect(result.truncated).toBe(true)
  expect(result.items[0]).toEqual({id:item.id,job_id:'job',agent:'agent',bytes:5,created_at:123})
  expect(()=>publicStoredResultList({ok:true,enabled:true,items:[{...item,id:'invalid'}]})).toThrow()
})

describe('consented provider result access',()=>{
  const input={request_id:'8ac2a930-9b4a-4e74-994b-300f376982eb',result_id:'a'.repeat(16)}
  it('reads only after confirmation and validates the returned ID',async()=>{
    const window={isDestroyed:()=>false,webContents:{}}
    const read=vi.fn(async()=>({ok:true,result:{id:input.result_id,content:'local'}}))
    const deps={getTrustedWindow:()=>window,confirm:async()=>true,read}
    await expect(readConsentedProviderResult(input,new AbortController().signal,deps)).resolves.toMatchObject({status:'read',content:'local'})
    expect(read).toHaveBeenCalledWith(input.result_id)
    read.mockResolvedValueOnce({ok:true,result:{id:'b'.repeat(16),content:'other'}})
    await expect(readConsentedProviderResult(input,new AbortController().signal,deps)).rejects.toThrow('unavailable')
  })
  it('does not read after cancellation, abort or window replacement',async()=>{
    const window={isDestroyed:()=>false,webContents:{}}
    const read=vi.fn()
    const signal=new AbortController()
    await expect(readConsentedProviderResult(input,signal.signal,{getTrustedWindow:()=>window,confirm:async()=>false,read}))
      .resolves.toMatchObject({status:'cancelled'})
    await expect(readConsentedProviderResult(input,signal.signal,{getTrustedWindow:()=>({...window}),confirm:async()=>true,read})).rejects.toThrow('autorizada')
    await expect(readConsentedProviderResult(input,signal.signal,{getTrustedWindow:()=>window,confirm:async()=>{signal.abort();return true},read})).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  })
})

describe('provider bridge argument policy',()=>{
  it('allows the result payload and retains the other envelope limits',()=>{
    expect(()=>validateProviderBridgeArgumentLimit('results_save',['job','agent','text'])).not.toThrow()
    expect(()=>validateProviderBridgeArgumentLimit('results_save',[1,2,3,4])).toThrow(/Argumentos inválidos/)
    for(const method of ['fetch_models','test_provider']) {
      expect(()=>validateProviderBridgeArgumentLimit(method,[1,2,3,4])).not.toThrow()
      expect(()=>validateProviderBridgeArgumentLimit(method,[1,2,3,4,5])).toThrow()
    }
    expect(()=>validateProviderBridgeArgumentLimit('state',[1,2,3])).toThrow()
    expect(()=>validateProviderBridgeArgumentLimit('results_save',null)).toThrow()
  })

  it('enforces exact result fields and UTF-8 byte limits',()=>{
    expect(validateProviderBridgeResultSaveArgs(['job-1','agent','é'.repeat(131072)])[0]).toBe('job-1')
    for(const args of [['job','agent'],['job','agent','text','extra'],['../job','agent','text'],
      ['job','','text'],['job','x'.repeat(61),'text'],['job','agent',''],['job','agent','é'.repeat(131073)],['job','agent',42]]) {
      expect(()=>validateProviderBridgeResultSaveArgs(args)).toThrow()
    }
  })

  function setup(){
    const sender={}
    const window={webContents:sender,isDestroyed:()=>false}
    const deps={getTrustedWindow:()=>window,confirm:vi.fn(async()=>true),save:vi.fn(async()=>({ok:true,result:{id:'0123456789abcdef'}}))}
    return {sender,window,deps}
  }
  it('dispatches the validated snapshot only after native consent',async()=>{
    const {sender,deps}=setup()
    let approve!:(value:boolean)=>void
    deps.confirm.mockImplementation(()=>new Promise<boolean>(resolve=>{approve=resolve}))
    const args=['job','agent','text']
    const pending=runProviderBridgeResultSaveIpc(sender,args,deps)
    expect(deps.save).not.toHaveBeenCalled()
    args[2]='changed'
    approve(true)
    await expect(pending).resolves.toMatchObject({ok:true})
    expect(deps.save).toHaveBeenCalledExactlyOnceWith('job','agent','text')
  })
  it('does not dispatch on cancellation, invalid input or untrusted sender',async()=>{
    const {sender,deps}=setup()
    deps.confirm.mockResolvedValue(false)
    await expect(runProviderBridgeResultSaveIpc(sender,['job','agent','text'],deps)).resolves.toEqual({ok:false,cancelled:true})
    await expect(runProviderBridgeResultSaveIpc({},['job','agent','text'],deps)).rejects.toThrow('Janela não autorizada')
    await expect(runProviderBridgeResultSaveIpc(sender,['job','agent','text','extra'],deps)).rejects.toThrow()
    expect(deps.confirm).toHaveBeenCalledTimes(1)
    expect(deps.save).not.toHaveBeenCalled()
  })
  it('rejects a window replaced or destroyed while confirmation is open',async()=>{
    const {sender,window,deps}=setup()
    let destroyed=false
    window.isDestroyed=()=>destroyed
    deps.confirm.mockImplementation(async()=>{destroyed=true;return true})
    await expect(runProviderBridgeResultSaveIpc(sender,['job','agent','text'],deps)).rejects.toThrow('Janela não autorizada')
    expect(deps.save).not.toHaveBeenCalled()
    destroyed=false
    deps.confirm.mockImplementation(async()=>true)
    let reads=0
    await expect(runProviderBridgeResultSaveIpc(sender,['job','agent','text'],{...deps,getTrustedWindow:()=>++reads===1?window:{...window}})).rejects.toThrow('Janela não autorizada')
    expect(deps.save).not.toHaveBeenCalled()
  })
})


it('saves only after consent for the same trusted window and checks the receipt',async()=>{
  const id='8ac2a930-9b4a-4e74-994b-300f376982eb'
  const window={isDestroyed:()=>false,webContents:{}}
  const save=vi.fn(async()=>({ok:true,result:{id:'a'.repeat(16)}}))
  const signal=new AbortController()
  const args=['job','agent','content']
  await expect(saveConsentedProviderResult(id,args,signal.signal,{getTrustedWindow:()=>window,confirm:async()=>false,save})).resolves.toMatchObject({status:'cancelled'})
  await expect(saveConsentedProviderResult(id,args,signal.signal,{getTrustedWindow:()=>({...window}),confirm:async()=>true,save})).rejects.toThrow('autorizada')
  await expect(saveConsentedProviderResult(id,args,signal.signal,{getTrustedWindow:()=>window,confirm:async()=>{signal.abort();return true},save})).rejects.toThrow()
  expect(save).not.toHaveBeenCalled()
  await expect(saveConsentedProviderResult(id,args,new AbortController().signal,{getTrustedWindow:()=>window,confirm:async()=>true,save})).resolves.toEqual({request_id:id,status:'saved',result_id:'a'.repeat(16)})
  expect(save).toHaveBeenCalledExactlyOnceWith(...args)
  save.mockResolvedValueOnce({ok:false,result:{id:'invalid'}})
  await expect(saveConsentedProviderResult(id,args,new AbortController().signal,{getTrustedWindow:()=>window,confirm:async()=>true,save})).rejects.toThrow('confirmada')
})
