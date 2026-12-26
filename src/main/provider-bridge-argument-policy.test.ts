import {describe,expect,it,vi} from 'vitest'
import {runProviderBridgeResultSaveIpc,validateProviderBridgeArgumentLimit,validateProviderBridgeResultSaveArgs} from './provider-bridge-argument-policy'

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
