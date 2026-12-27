import { describe, expect, it } from 'vitest'
import { captureRuntimeConsentScope } from './runtime-consent-scope'

describe('runtime consent scope',()=>{
  it('invalidates consent on project, path, host or window changes',()=>{
    let destroyed=false
    const window={isDestroyed:()=>destroyed}
    const host={}
    const workspace={projectId:'a',path:'C:/a'}
    let state={host,workspace,window}
    const current=captureRuntimeConsentScope(()=>state)
    expect(current()).toBe(true)
    workspace.path='C:/b'
    expect(current()).toBe(false)
    workspace.path='C:/a'
    state={host:{},workspace,window}
    expect(current()).toBe(false)
    state={host,workspace,window:{isDestroyed:()=>false}}
    expect(current()).toBe(false)
    state={host,workspace,window}
    destroyed=true
    expect(current()).toBe(false)
  })
})
