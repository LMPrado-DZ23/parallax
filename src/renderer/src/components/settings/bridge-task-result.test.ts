import {describe,expect,it,vi} from 'vitest'
import {saveBridgeTaskResult} from './bridge-task-result'

describe('explicit task result storage',()=>{
  it('never dispatches or enables storage when disabled',async()=>{
    const call=vi.fn()
    await expect(saveBridgeTaskResult(call,false,'task-1','agent','result')).rejects.toThrow('Ative')
    expect(call).not.toHaveBeenCalled()
  })
  it('submits exactly one explicit save and requires a receipt',async()=>{
    const call=vi.fn(async()=>({ok:true,result:{id:'0123456789abcdef'}}))
    await expect(saveBridgeTaskResult(call,true,'task-1',' agent ','result')).resolves.toBe('saved')
    expect(call).toHaveBeenCalledExactlyOnceWith('results_save','task-1','agent','result')
  })
  it('does not retry cancelled, rejected or unconfirmed writes',async()=>{
    const cancelled=vi.fn(async()=>({ok:false,cancelled:true}))
    await expect(saveBridgeTaskResult(cancelled,true,'task','agent','text')).resolves.toBe('cancelled')
    expect(cancelled).toHaveBeenCalledTimes(1)
    for(const response of [null,{ok:false,error:'disabled'},{ok:true},{ok:true,result:{id:'bad'}}]) {
      const call=vi.fn(async()=>response)
      await expect(saveBridgeTaskResult(call,true,'task','agent','text')).rejects.toThrow()
      expect(call).toHaveBeenCalledTimes(1)
    }
  })
  it('rejects invalid identifiers and oversized UTF-8 before dispatch',async()=>{
    const call=vi.fn()
    await expect(saveBridgeTaskResult(call,true,'../task','agent','text')).rejects.toThrow()
    await expect(saveBridgeTaskResult(call,true,'task','agent','é'.repeat(131073))).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
  })
})
