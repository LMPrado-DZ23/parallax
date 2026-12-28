import { describe, expect, it, vi } from 'vitest'
import { BoundAbortableFlights, SharedAbortableFlights } from './shared-abortable-flight'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('SharedAbortableFlights', () => {
  it('runs only one operation for identical concurrent keys', async () => {
    const flights = new SharedAbortableFlights<string>()
    const gate = deferred<string>()
    const start = vi.fn(() => gate.promise)
    const first = flights.run('same', start)
    const second = flights.run('same', start)
    await Promise.resolve()
    expect(start).toHaveBeenCalledTimes(1)
    gate.resolve('started')
    await expect(Promise.all([first, second])).resolves.toEqual(['started', 'started'])
  })

  it('keeps a shared operation alive when one subscriber cancels', async () => {
    const flights = new SharedAbortableFlights<string>()
    const gate = deferred<string>()
    let operationSignal!: AbortSignal
    const start = vi.fn((signal: AbortSignal) => { operationSignal = signal; return gate.promise })
    const firstController = new AbortController()
    const first = flights.run('same', start, firstController.signal)
    const second = flights.run('same', start)
    await Promise.resolve()
    firstController.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    expect(operationSignal.aborted).toBe(false)
    gate.resolve('started')
    await expect(second).resolves.toBe('started')
  })

  it('aborts the underlying operation when all subscribers cancel', async () => {
    const flights = new SharedAbortableFlights<string>()
    const gate = deferred<string>()
    let operationSignal!: AbortSignal
    const firstController = new AbortController()
    const secondController = new AbortController()
    const first = flights.run('same', signal => { operationSignal = signal; return gate.promise }, firstController.signal)
    const second = flights.run('same', () => gate.promise, secondController.signal)
    await Promise.resolve()
    firstController.abort()
    secondController.abort()
    await expect(Promise.all([first, second])).rejects.toMatchObject({ name: 'AbortError' })
    expect(operationSignal.aborted).toBe(true)
    gate.resolve('late completion')
  })

  it('does not call start when every caller cancels before the start microtask', async () => {
    const flights = new SharedAbortableFlights<string>()
    const controller = new AbortController()
    const start = vi.fn(async () => 'must not start')
    const settled = vi.fn()
    const operation = flights.run('same', start, controller.signal, settled)
    controller.abort()
    await expect(operation).rejects.toMatchObject({ name: 'AbortError' })
    await Promise.resolve()
    expect(start).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
    await expect(flights.run('same', async () => 'new')).resolves.toBe('new')
  })

  it('refuses a retry until an aborted but non-cooperative operation settles', async () => {
    const flights = new SharedAbortableFlights<string>()
    const gate = deferred<string>()
    const controller = new AbortController()
    const first = flights.run('same', () => gate.promise, controller.signal)
    await Promise.resolve()
    controller.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    await expect(flights.run('same', async () => 'unsafe retry')).rejects.toThrow('still reconciling')
    gate.resolve('late result')
    await new Promise(resolve => setTimeout(resolve, 0))
    await expect(flights.run('same', async () => 'safe retry')).resolves.toBe('safe retry')
  })

  it('cleans up failed operations so a later start can retry', async () => {
    const flights = new SharedAbortableFlights<string>()
    await expect(flights.run('same', async () => { throw new Error('failed') })).rejects.toThrow('failed')
    await expect(flights.run('same', async () => 'retried')).resolves.toBe('retried')
  })
})

describe('BoundAbortableFlights',()=>{
  it('shares identical requests and rejects conflicting payloads',async()=>{
    const flights=new BoundAbortableFlights<string>()
    const gate=deferred<string>()
    const start=vi.fn(()=>gate.promise)
    const first=flights.run('project:mission','digest-a',start)
    const second=flights.run('project:mission','digest-a',start)
    await expect(flights.run('project:mission','digest-b',start)).rejects.toThrow('idempotency conflict')
    expect(start).toHaveBeenCalledOnce()
    gate.resolve('receipt')
    await expect(Promise.all([first,second])).resolves.toEqual(['receipt','receipt'])
    await expect(flights.run('project:mission','digest-b',async()=> 'next')).resolves.toBe('next')
  })
  it('does not reserve an already cancelled request',async()=>{
    const flights=new BoundAbortableFlights<string>()
    const controller=new AbortController()
    controller.abort()
    await expect(flights.run('key','a',async()=> 'bad',controller.signal)).rejects.toMatchObject({name:'AbortError'})
    await expect(flights.run('key','b',async()=> 'ok')).resolves.toBe('ok')
  })
})
