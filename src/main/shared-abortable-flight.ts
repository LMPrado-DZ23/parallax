type Flight<T> = {
  controller: AbortController
  subscribers: Set<symbol>
  promise: Promise<T>
}

function abortError(): Error {
  const error = new Error('The request was cancelled')
  error.name = 'AbortError'
  return error
}

/** Deduplicates one idempotent start while keeping client cancellation independent. */
export class SharedAbortableFlights<T> {
  private readonly flights = new Map<string, Flight<T>>()

  run(key: string, start: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, onSettled?: () => void): Promise<T> {
    if (!key) return Promise.reject(new TypeError('flight key is required'))
    if (signal?.aborted) return Promise.reject(abortError())

    let flight = this.flights.get(key)
    if (flight?.controller.signal.aborted) {
      return Promise.reject(new Error('The previous start is still reconciling after cancellation'))
    }
    if (!flight) {
      const created: Flight<T> = {controller: new AbortController(), subscribers: new Set(), promise: Promise.resolve(undefined as T)}
      this.flights.set(key, created)
      created.promise = Promise.resolve().then(() => {
        if (created.controller.signal.aborted) throw abortError()
        return start(created.controller.signal)
      }).finally(() => {
        if (this.flights.get(key) === created) this.flights.delete(key)
        onSettled?.()
      })
      flight = created
    }

    const current = flight
    const subscriber = Symbol(key)
    current.subscribers.add(subscriber)
    return new Promise<T>((resolve, reject) => {
      let released = false
      const release = () => {
        if (released) return
        released = true
        signal?.removeEventListener('abort', onAbort)
        current.subscribers.delete(subscriber)
        if (current.subscribers.size === 0 && this.flights.get(key) === current) current.controller.abort()
      }
      const onAbort = () => {
        release()
        reject(abortError())
      }
      signal?.addEventListener('abort', onAbort, {once: true})
      if (signal?.aborted) onAbort()
      current.promise.then(value => { release(); resolve(value) }, error => { release(); reject(error) })
    })
  }
}


/** Coalesce only identical requests for the same identity. */
export class BoundAbortableFlights<T> {
  private readonly flights=new SharedAbortableFlights<T>()
  private readonly bindings=new Map<string,string>()

  run(key:string,binding:string,start:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T> {
    if (!key || !binding) return Promise.reject(new TypeError('flight identity and binding are required'))
    if (signal?.aborted) return Promise.reject(abortError())
    const previous=this.bindings.get(key)
    if (previous && previous!==binding) return Promise.reject(new Error('mission idempotency conflict'))
    this.bindings.set(key,binding)
    return this.flights.run(key,start,signal,()=>{
      if(this.bindings.get(key)===binding) this.bindings.delete(key)
    })
  }
}
