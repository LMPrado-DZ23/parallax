import {describe, expect, it, vi} from 'vitest'
import {SingleFlight} from './single-flight'

describe('single-flight initialization',()=>{
  it('shares initialization for the same mission while allowing other missions to proceed',async()=>{
    const flights=new SingleFlight<object>()
    let release!:()=>void
    const gate=new Promise<void>(resolve=>{release=resolve})
    const init=vi.fn(async()=>{await gate;return {session:1}})
    const first=flights.run('project/mission',init)
    const second=flights.run('project/mission',init)
    expect(first).toBe(second)
    await expect(flights.run('project/other',async()=>({session:2}))).resolves.toEqual({session:2})
    release()
    expect(await first).toBe(await second)
    expect(init).toHaveBeenCalledTimes(1)
  })

  it('allows retry after failed initialization',async()=>{
    const flights=new SingleFlight<number>()
    await expect(flights.run('mission',async()=>{throw new Error('unavailable')})).rejects.toThrow('unavailable')
    await expect(flights.run('mission',async()=>42)).resolves.toBe(42)
  })
})
