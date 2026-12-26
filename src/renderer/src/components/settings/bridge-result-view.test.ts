import {describe,expect,it} from 'vitest'
import {resolveBridgeResultView} from './bridge-result-view'

describe('bridge result view',()=>{
  const id='0123456789abcdef'
  it('keeps local reads distinct from explicitly prepared exports',()=>{
    const response={ok:true,result:{id,content:'redacted text',privateField:'ignored'}}
    expect(resolveBridgeResultView(response,id,'read')).toEqual({id,content:'redacted text',kind:'read'})
    expect(resolveBridgeResultView(response,id,'export')).toEqual({id,content:'redacted text',kind:'export'})
  })
  it('does not prepare an export on cancellation or failure',()=>{
    expect(resolveBridgeResultView({ok:false,cancelled:true},id,'export')).toBeNull()
    expect(()=>resolveBridgeResultView({ok:false,error:'disabled'},id,'export')).toThrow('disabled')
  })
  it('rejects unrelated, malformed and oversized responses',()=>{
    for(const response of [null,[],{ok:true},{ok:true,result:{id:'other',content:'text'}},
      {ok:true,result:{id,content:42}},{ok:true,result:{id,content:'é'.repeat(131073)}}]) {
      expect(()=>resolveBridgeResultView(response,id,'export')).toThrow()
    }
  })
})
