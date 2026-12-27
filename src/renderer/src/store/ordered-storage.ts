import type { PersistStorage, StorageValue } from 'zustand/middleware'

/** Ordered, coalesced persistence for a single Zustand storage instance. */
export function createOrderedStorage<T>(backend: {
  get: (name: string) => Promise<StorageValue<T> | undefined>
  set: (name: string, value: StorageValue<T>) => Promise<void>
  del: (name: string) => Promise<void>
}, delay = 500, onError: (error: unknown) => void = console.error) {
  let pending: { name: string; value: StorageValue<T> } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let tail: Promise<void> = Promise.resolve()

  function enqueue(operation: () => Promise<void>): Promise<void> {
    const result = tail.then(operation)
    // Keep subsequent operations usable after a failed write.
    tail = result.catch((error: unknown) => { onError(error) })
    return result
  }

  function flush(): Promise<void> {
    if (timer) clearTimeout(timer)
    timer = undefined
    const next = pending
    pending = undefined
    if (next) return enqueue(() => backend.set(next.name, next.value))
    return tail
  }

  const storage: PersistStorage<T> = {
    async getItem(name) {
      await flush()
      return (await backend.get(name)) ?? null
    },
    setItem(name, value) {
      if (pending && pending.name !== name) void flush().catch(() => {})
      pending = { name, value }
      if (!timer) timer = setTimeout(() => { void flush().catch(() => {}) }, delay)
    },
    removeItem(name) {
      // A queued write must finish before deletion, and pending data must not resurrect it.
      if (pending?.name === name) {
        pending = undefined
        if (timer) clearTimeout(timer)
        timer = undefined
      } else if (pending) {
        void flush().catch(() => {})
      }
      return enqueue(() => backend.del(name))
    },
  }
  return { storage, flush }
}
