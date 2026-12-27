import {describe,expect,it,vi} from 'vitest'
import {applyBridgeRefresh,createBridgeRefreshGeneration,isVerifiedTargetSnapshot,refreshBridgeOnLoginReturn} from './bridge-refresh'

describe('partial gateway refresh',()=>{
  it('only permits destination actions after a successful list response',()=>{
    expect(isVerifiedTargetSnapshot({status:'rejected',reason:new Error('offline')})).toBe(false)
    expect(isVerifiedTargetSnapshot({status:'fulfilled',value:null})).toBe(false)
    expect(isVerifiedTargetSnapshot({status:'fulfilled',value:[{id:'codex'}]})).toBe(true)
    expect(isVerifiedTargetSnapshot({status:'fulfilled',value:[]})).toBe(true)
  })
  it('refreshes on return from browser only while login is pending',()=>{
    const target = new EventTarget(), refresh = vi.fn()
    expect(refreshBridgeOnLoginReturn(target, false, refresh)).toBeUndefined()
    target.dispatchEvent(new Event('focus'))
    expect(refresh).not.toHaveBeenCalled()
    const cleanup = refreshBridgeOnLoginReturn(target, true, refresh)
    target.dispatchEvent(new Event('focus'))
    expect(refresh).toHaveBeenCalledOnce()
    cleanup?.()
    target.dispatchEvent(new Event('focus'))
    expect(refresh).toHaveBeenCalledOnce()
  })
  it('ignores stale results and invalidates outstanding work on unmount',async()=>{
    const generations=createBridgeRefreshGeneration()
    let resolveOld!:(value:string)=>void
    const old=new Promise<string>(resolve=>{resolveOld=resolve})
    const updates:string[]=[]
    const first=generations.start()
    const pending=old.then(value=>{if(generations.isCurrent(first)) updates.push(value)})
    const second=generations.start()
    if(generations.isCurrent(second)) updates.push('new')
    resolveOld('old')
    await pending
    expect(updates).toEqual(['new'])
    generations.invalidate()
    expect(generations.isCurrent(second)).toBe(false)
  })

  it('keeps existing data on failure while applying other successful sections',async()=>{
    const [failed,success]=await Promise.allSettled([Promise.reject(new Error('offline')),Promise.resolve(['model'])])
    const old=vi.fn(), update=vi.fn()
    expect(applyBridgeRefresh(failed,old)).toBe(false)
    expect(applyBridgeRefresh(success,update)).toBe(true)
    expect(old).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(['model'])
  })
  it('applies empty successful responses so removed items disappear',()=>{
    const update=vi.fn()
    expect(applyBridgeRefresh({status:'fulfilled',value:[]},update)).toBe(true)
    expect(update).toHaveBeenCalledWith([])
  })
})
