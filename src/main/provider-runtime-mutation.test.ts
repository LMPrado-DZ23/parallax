import { describe, expect, it, vi } from 'vitest'
import { createProviderRuntimeMutation } from './provider-runtime-mutation'

describe('provider runtime mutations', () => {
  it('invalidates before mutation and refreshes before returning', async () => {
    const events: string[] = []
    const mutate = createProviderRuntimeMutation({
      invalidate: () => events.push('invalidate'),
      refresh: async () => { events.push('refresh') },
    })
    expect(await mutate(async () => { events.push('change'); return 42 })).toBe(42)
    expect(events).toEqual(['invalidate', 'change', 'refresh'])
  })

  it('serializes mutations and synchronization without allowing stale refreshes', async () => {
    const events: string[] = []
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const mutate = createProviderRuntimeMutation({
      invalidate: () => events.push('invalidate'),
      refresh: async () => { events.push('refresh') },
    })
    const first = mutate(async () => { events.push('first'); await gate })
    const second = mutate(async () => { events.push('second') })
    const sync = mutate.synchronize()
    await Promise.resolve()
    expect(events).toEqual(['invalidate', 'first'])
    release()
    await Promise.all([first, second, sync])
    expect(events).toEqual(['invalidate', 'first', 'refresh', 'invalidate', 'second', 'refresh', 'refresh'])
  })

  it('preserves the original error and continues processing after failure', async () => {
    const refresh = vi.fn().mockRejectedValueOnce(new Error('state unavailable')).mockResolvedValue(undefined)
    const invalidate = vi.fn()
    const mutate = createProviderRuntimeMutation({ invalidate, refresh })
    await expect(mutate(async () => { throw new Error('mutation failed') })).rejects.toThrow('mutation failed')
    await expect(mutate(async () => 'ok')).resolves.toBe('ok')
    expect(invalidate).toHaveBeenCalledTimes(2)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('reports refresh failure after a successful mutation', async () => {
    const mutate = createProviderRuntimeMutation({ invalidate: () => {}, refresh: async () => { throw new Error('offline') } })
    await expect(mutate(async () => true)).rejects.toThrow('offline')
  })
})
