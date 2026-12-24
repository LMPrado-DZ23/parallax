import { describe, expect, it } from 'vitest'
import { acpProfileReadiness, selectDistinctAcpProfiles, type AcpProfileCheck } from './acp-profile-readiness'

const ready = (profileId: string): AcpProfileCheck => ({
  profileId, executable: 'available', authentication: 'ready', protocol: 'supported',
})

describe('acpProfileReadiness', () => {
  it('selects exact distinct profiles in role order and rejects ambiguous identities', () => {
    const profiles=[{id:'a'},{id:'b'},{id:'c'}]
    expect(selectDistinctAcpProfiles(profiles,['c','a'])).toEqual([{id:'c'},{id:'a'}])
    expect(()=>selectDistinctAcpProfiles(profiles,['a','a'])).toThrow()
    expect(()=>selectDistinctAcpProfiles(profiles,['missing','a'])).toThrow()
    expect(()=>selectDistinctAcpProfiles([...profiles,{id:'a'}],['a','b'])).toThrow()
  })

  it('requires an explicit selection even when exactly one profile is ready', () => {
    for (const id of [undefined, null, '', '  ']) {
      expect(acpProfileReadiness(id, [ready('a')])).toEqual({ ready: false, profileId: null, reason: 'selection-required' })
    }
  })

  it('uses only the exact selected ID and rejects missing or duplicate IDs', () => {
    expect(acpProfileReadiness('b', [ready('a'), ready('b')])).toEqual({ ready: true, profileId: 'b' })
    expect(acpProfileReadiness(' b ', [ready('b')])).toEqual({ ready: false, profileId: ' b ', reason: 'profile-not-found' })
    expect(acpProfileReadiness('b', [ready('b'), ready('b')])).toEqual({ ready: false, profileId: 'b', reason: 'ambiguous-profile' })
  })

  it.each([
    [{ executable: 'missing' }, 'executable-missing'],
    [{ authentication: 'required' }, 'authentication-required'],
    [{ protocol: 'unsupported' }, 'protocol-unsupported'],
    [{ executable: 'unknown' }, 'checks-incomplete'],
    [{ authentication: 'unknown' }, 'checks-incomplete'],
    [{ protocol: 'unknown' }, 'checks-incomplete'],
  ] as const)('blocks %j without falling back to another ready profile', (override, reason) => {
    expect(acpProfileReadiness('a', [{ ...ready('a'), ...override }, ready('b')])).toEqual({ ready: false, profileId: 'a', reason })
  })
})
