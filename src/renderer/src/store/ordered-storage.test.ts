import { describe, expect, it, vi } from 'vitest'
import type { StorageValue } from 'zustand/middleware'
import { createOrderedStorage } from './ordered-storage'

type State = { sessions: Record<string, string> }
const value = (text: string): StorageValue<State> => ({ state: { sessions: { a: text } }, version: 1 })

describe('ordered session persistence', () => {
  it('coalesces streaming updates and restores the latest snapshot', async () => {
    const data = new Map<string, StorageValue<State>>()
    const set = vi.fn(async (key: string, v: StorageValue<State>) => { data.set(key, v) })
    const { storage, flush } = createOrderedStorage<State>({
      get: async key => data.get(key), set, del: async key => { data.delete(key) },
    })
    storage.setItem('parallax-state', value('partial'))
    storage.setItem('parallax-state', value('final'))
    await flush()
    expect(set).toHaveBeenCalledTimes(1)
    const restarted = createOrderedStorage<State>({
      get: async key => data.get(key), set, del: async key => { data.delete(key) },
    })
    expect(await restarted.storage.getItem('parallax-state')).toEqual(value('final'))
  })

  it('serializes in-flight writes and deletion without resurrecting history', async () => {
    const data = new Map<string, StorageValue<State>>()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const { storage, flush } = createOrderedStorage<State>({
      get: async key => data.get(key),
      set: async (key, v) => { await gate; data.set(key, v) },
      del: async key => { data.delete(key) },
    })
    storage.setItem('parallax-state', value('old'))
    const writing = flush()
    storage.setItem('parallax-state', value('pending'))
    const deleting = storage.removeItem('parallax-state')
    release()
    await writing
    await deleting
    expect(await storage.getItem('parallax-state')).toBeNull()
  })

  it('reports failures and permits later writes', async () => {
    const errors: unknown[] = []
    let fail = true
    let saved: StorageValue<State> | undefined
    const { storage, flush } = createOrderedStorage<State>({
      get: async () => saved,
      set: async (_, v) => { if (fail) throw new Error('disk'); saved = v },
      del: async () => {},
    }, 500, error => { errors.push(error) })
    storage.setItem('parallax-state', value('first'))
    await expect(flush()).rejects.toThrow('disk')
    expect(errors).toHaveLength(1)
    fail = false
    storage.setItem('parallax-state', value('second'))
    await flush()
    expect(await storage.getItem('parallax-state')).toEqual(value('second'))
  })
})
