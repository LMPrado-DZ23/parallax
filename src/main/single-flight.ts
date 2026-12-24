/** Coalesce concurrent initialization for the same key. Failed attempts can be retried. */
export class SingleFlight<T> {
  private readonly pending = new Map<string, Promise<T>>()

  run(key: string, initialize: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key)
    if (existing) return existing
    const operation = Promise.resolve().then(initialize)
    this.pending.set(key, operation)
    void operation.finally(() => {
      if (this.pending.get(key) === operation) this.pending.delete(key)
    }).catch(() => {})
    return operation
  }
}
