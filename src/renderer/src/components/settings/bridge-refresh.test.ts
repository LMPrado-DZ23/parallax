import {describe,expect,it,vi} from 'vitest'
import {applyBridgeRefresh,createBridgeRefreshGeneration} from './bridge-refresh'

describe('partial gateway refresh',()=>{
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
