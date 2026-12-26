import { describe, expect, it, vi } from 'vitest'
import { syncProviderRuntimeCatalog } from './provider-runtime-catalog-sync'

describe('provider runtime catalog synchronization', () => {
  it('replaces the runtime catalog with authoritative bridge profiles', async () => {
    const profiles = [{ name: 'test', models: [{ id: 'new-model' }] }]
    const replace = vi.fn()
    await syncProviderRuntimeCatalog({ readState: async () => ({ providers: profiles }), replace })
    expect(replace).toHaveBeenCalledExactlyOnceWith(profiles)
  })

  it.each([null, {}, { providers: null }])('clears stale routes for invalid state %j', async state => {
    const replace = vi.fn()
    await expect(syncProviderRuntimeCatalog({ readState: async () => state, replace })).rejects.toThrow(/Invalid/)
    expect(replace).toHaveBeenCalledExactlyOnceWith([])
  })

  it('clears stale routes when reading or validating the catalog fails', async () => {
    const replace = vi.fn().mockImplementationOnce(() => { throw new Error('invalid catalog') })
    await expect(syncProviderRuntimeCatalog({ readState: async () => ({ providers: [{}] }), replace })).rejects.toThrow('invalid catalog')
    expect(replace).toHaveBeenLastCalledWith([])
    const readFailure = vi.fn()
    await expect(syncProviderRuntimeCatalog({ readState: async () => { throw new Error('offline') }, replace: readFailure })).rejects.toThrow('offline')
    expect(readFailure).toHaveBeenCalledExactlyOnceWith([])
  })
})
