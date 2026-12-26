/** Serialize catalog mutations and remove routable credentials while state is uncertain. */
export function createProviderRuntimeMutation(options: {
  invalidate(): unknown
  refresh(): Promise<void>
}) {
  let tail: Promise<unknown> = Promise.resolve()
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = tail.then(operation)
    tail = run.catch(() => undefined)
    return run
  }
  const mutate = <T>(operation: () => Promise<T>): Promise<T> => enqueue(async () => {
      options.invalidate()
      let result: T
      try {
        result = await operation()
      } catch (error) {
        // Keep the registry empty if the authoritative state cannot be read.
        try { await options.refresh() } catch { /* preserve the mutation error */ }
        throw error
      }
      await options.refresh()
      return result
  })
  return Object.assign(mutate, { synchronize: () => enqueue(options.refresh) })
}
