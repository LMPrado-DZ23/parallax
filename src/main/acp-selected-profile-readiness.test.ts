import { describe, expect, it, vi } from 'vitest'
import { verifySelectedAcpProfiles } from './acp-selected-profile-readiness'

const a = 'parallax-acp-' + 'a'.repeat(32)
const b = 'parallax-acp-' + 'b'.repeat(32)
const c = 'parallax-acp-' + 'c'.repeat(32)
function catalog() {
  return {
    list: vi.fn(async () => [{id: a}, {id: b}]),
    resolve: vi.fn(async (id: string) => ({id})),
  }
}

describe('selected ACP profile verification', () => {
  it('revalidates exactly the selected registered profiles in order', async () => {
    const source = catalog()
    const result = await verifySelectedAcpProfiles({profileIds: [b, a]}, source)
    expect(result.ready).toBe(true)
    expect(result.checks).toEqual([{profileId: b, ready: true}, {profileId: a, ready: true}])
    expect(source.resolve.mock.calls).toEqual([[b], [a]])
  })

  it('rejects invalid or unregistered selections before verification', async () => {
    const source = catalog()
    for (const input of [null, {profileIds: [a]}, {profileIds: [a, a]}, {profileIds: [a, c]},
      {profileIds: [a, b], authenticated: true}, {profileIds: [a, '--command']}]) {
      expect((await verifySelectedAcpProfiles(input, source)).ready).toBe(false)
    }
    expect(source.resolve).not.toHaveBeenCalled()
  })

  it('fails closed on verifier failure or identity substitution', async () => {
    const source = catalog()
    source.resolve.mockImplementation(async id => {
      if (id === a) throw new Error('verification failed')
      return {id: c}
    })
    const result = await verifySelectedAcpProfiles({profileIds: [a, b]}, source)
    expect(result.ready).toBe(false)
    expect(result.checks.every(check => !check.ready)).toBe(true)
  })
})
