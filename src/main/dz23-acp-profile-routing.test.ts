import { describe, expect, it } from 'vitest'
import { MAX_ACP_ROUTING_CANDIDATES, routeAcpProfile, type AcpComplexityLevel, type AcpProfileRoutingCandidate, type AcpProfileRoutingRequest } from './dz23-acp-profile-routing'

const candidate = (profileId: string, overrides: Partial<AcpProfileRoutingCandidate> = {}): AcpProfileRoutingCandidate => {
  const cost = overrides.costUsdPerDispatch ?? 0.2
  const source = overrides.costSource ?? 'operator_declared'
  return {
    profileId, provider: 'acme-cli', capabilities: ['code_review'], supportedComplexity: [2], protocol: 'acp',
    identity: { vendor: 'Acme', model: 'Review 1', executableDigest: 'sha256:abc' },
    authenticationStatus: 'verified', authorized: true, available: true, costUsdPerDispatch: cost, costSource: source,
    costEvidence: { id: 'price-table-test', source, amountUsdPerDispatch: cost, validUntil: '2099-01-01T00:00:00.000Z' },
    ...overrides,
  }
}
const request = (overrides: Partial<AcpProfileRoutingRequest> = {}): AcpProfileRoutingRequest => ({
  taskType: 'code_review', complexity: 2, costCeilingUsd: 1, mode: 'executor', ...overrides,
})

describe('routeAcpProfile', () => {
  it('rejects every duplicate profile even when declarations differ or discovery order changes', () => {
    const items = [candidate('duplicate', {costUsdPerDispatch: 0.01}), candidate('duplicate', {costUsdPerDispatch: 0.9}), candidate('unique')]
    for (const ordered of [items, [...items].reverse()]) {
      const result = routeAcpProfile(ordered, request())
      expect(result.selected?.profileId).toBe('unique')
      expect(result.exclusions.filter(item => item.profileId === 'duplicate')).toEqual([
        {profileId:'duplicate', reasons:['invalid_profile_id']}, {profileId:'duplicate', reasons:['invalid_profile_id']},
      ])
    }
  })
  it('excludes the primary identity from executor escalation candidates too', () => {
    const result=routeAcpProfile([
      candidate('same-model',{identity:{vendor:'acme',model:'review 1'}}),
      candidate('same-binary',{identity:{vendor:'other',model:'other',executableDigest:'sha256:abc'}}),
      candidate('stronger',{identity:{vendor:'other',model:'strong',executableDigest:'sha256:def'}}),
    ],request({forbiddenIdentities:[{vendor:'Acme',model:'Review 1',executableDigest:'sha256:abc'}]}))
    expect(result.selected?.profileId).toBe('stronger')
    expect(result.exclusions.map(item=>item.reasons)).toEqual([['same_identity'],['same_identity']])
  })

  it('chooses least cost and breaks equal-cost ties by stable profile id', () => {
    const result = routeAcpProfile([candidate('z', { costUsdPerDispatch: 0.1 }), candidate('b', { costUsdPerDispatch: 0.1 }), candidate('a', { costUsdPerDispatch: 0.3 })], request())
    expect(result.selected?.profileId).toBe('b')
    expect(result.exclusions).toEqual([])
  })

  it('fails closed for unknown cost, auth, authorization, availability, identity and cost source', () => {
    const items = [
      candidate('cost', { costUsdPerDispatch: undefined }), candidate('auth', { authenticationStatus: undefined }),
      candidate('authorization', { authorized: undefined }), candidate('availability', { available: undefined }),
      candidate('identity', { identity: undefined }), candidate('source', { costSource: ' ' }), candidate('unknown-source', { costSource: 'zero-ish' }),
      candidate('evidence', { costEvidence: undefined }),
      candidate('mismatched-evidence', { costEvidence: { id: 'price-sheet', source: 'provider_price_table', amountUsdPerDispatch: 0.1, validUntil: '2099-01-01T00:00:00.000Z' } }),
    ]
    const result = routeAcpProfile(items, request())
    expect(result.selected).toBeUndefined()
    expect(result.exclusions.map(x => x.reasons[0])).toEqual([
      'unknown_or_invalid_cost', 'authentication_unverified', 'authorization_unknown_or_denied',
      'availability_unknown_or_unavailable', 'missing_identity', 'cost_source_missing', 'cost_source_missing', 'cost_evidence_missing', 'cost_evidence_mismatch',
    ])
  })

  it('excludes unsupported task, protocol, complexity and costs above ceiling', () => {
    const result = routeAcpProfile([
      candidate('task', { capabilities: ['other'] }), candidate('protocol', { protocol: 'other' }),
      candidate('complexity', { supportedComplexity: [1] }), candidate('price', { costUsdPerDispatch: 1.01 }),
    ], request({ costCeilingUsd: 1 }))
    expect(result.selected).toBeUndefined()
    expect(result.exclusions.map(x => x.reasons[0])).toEqual([
      'unsupported_capability', 'unsupported_protocol', 'unsupported_complexity', 'over_cost_ceiling',
    ])
  })

  it('accepts an explicit no-auth-required status and rejects unknown auth states', () => {
    expect(routeAcpProfile([candidate('offline', { authenticationStatus: 'not_required' })], request()).selected?.profileId).toBe('offline')
    expect(routeAcpProfile([candidate('unknown', { authenticationStatus: 'sometimes' as never })], request()).selected).toBeUndefined()
  })

  it('rejects same executor identity for auditor and selects a diverse candidate', () => {
    const executorIdentity = { vendor: 'Acme', model: 'Review 1', executableDigest: 'sha256:abc' }
    const sameVendorModel = candidate('same-model', { costUsdPerDispatch: 0.1, identity: { vendor: 'acme', model: 'review 1' } })
    const diverse = candidate('different', { costUsdPerDispatch: 0.4, identity: { vendor: 'Other', model: 'Review 2' } })
    const result = routeAcpProfile([sameVendorModel, diverse], request({ mode: 'independent_auditor', forbiddenIdentities: [executorIdentity] }))
    expect(result.selected?.profileId).toBe('different')
    expect(result.independenceStatus).toBe('declared_distinct_only')
    expect(result.exclusions).toEqual([{ profileId: 'same-model', reasons: ['same_identity'] }])
  })

  it('reports no diversity when every auditor candidate matches a forbidden executable digest', () => {
    const forbiddenIdentities = [{ vendor: 'Acme', model: 'Reviewer', executableDigest: 'SHA256:abc' }]
    const result = routeAcpProfile([
      candidate('one', { identity: { vendor: 'Acme', model: 'Alias One', executableDigest: 'sha256:abc' } }),
      candidate('two', { identity: { vendor: 'Other', model: 'Alias Two', executableDigest: 'sha256:abc' } }),
    ], request({ mode: 'independent_auditor', forbiddenIdentities }))
    expect(result.selected).toBeUndefined()
    expect(result.exclusions.map(x => x.reasons)).toEqual([['same_identity'], ['same_identity']])
  })

  it('does not call digest-only CLI identity an independent model reviewer', () => {
    const result = routeAcpProfile([candidate('digest-only', { identity: { executableDigest: 'sha256:unique' } })],
      request({ mode: 'independent_auditor', forbiddenIdentities: [{ vendor: 'Acme', model: 'Reviewer' }] }))
    expect(result.selected).toBeUndefined()
    expect(result.exclusions[0].reasons).toContain('reviewer_identity_unverified')
  })

  it('normalizes whitespace before comparing reviewer identities', () => {
    const executorIdentity = { vendor: 'Acme', model: 'Review 1', executableDigest: 'sha256:abc' }
    const padded = candidate('padded', { identity: { vendor: ' Acme ', model: 'Review 1 ', executableDigest: ' SHA256:ABC ' } })
    const result = routeAcpProfile([padded], request({ mode: 'independent_auditor', forbiddenIdentities: [executorIdentity] }))
    expect(result.selected).toBeUndefined()
    expect(result.exclusions[0].reasons).toContain('same_identity')
  })

  it('fails closed when an independent reviewer request lacks executor identity metadata', () => {
    expect(() => routeAcpProfile([candidate('only')], request({ mode: 'independent_auditor' }))).toThrow(/requires declared executor/i)
    expect(() => routeAcpProfile([candidate('only')], request({ mode: 'independent_auditor', forbiddenIdentities: [] }))).toThrow(/requires declared executor/i)
    expect(() => routeAcpProfile([candidate('only')], request({ mode: 'independent_auditor', forbiddenIdentities: [{ executableDigest: 'sha256:abc' }] }))).toThrow(/requires declared executor/i)
  })

  it('does not depend on input order or locale comparison for equal-cost identifiers', () => {
    const items = [candidate('é'), candidate('z')]
    const forward = routeAcpProfile(items, request()).selected?.profileId
    const reverse = routeAcpProfile([...items].reverse(), request()).selected?.profileId
    expect(forward).toBe('z')
    expect(reverse).toBe('z')
  })

  it('bounds candidate count and validates the request', () => {
    expect(() => routeAcpProfile(Array.from({ length: MAX_ACP_ROUTING_CANDIDATES + 1 }, (_, i) => candidate(String(i))), request())).toThrow(/limit/i)
    expect(() => routeAcpProfile([], request({ costCeilingUsd: Number.NaN }))).toThrow(/request/i)
    expect(() => routeAcpProfile([], request({ complexity: 5 as AcpComplexityLevel }))).toThrow(/request/i)
  })

  it('excludes malformed candidate values and non-object requests without accidental selection', () => {
    const malformed = routeAcpProfile([null as unknown as AcpProfileRoutingCandidate, [] as unknown as AcpProfileRoutingCandidate], request())
    expect(malformed.selected).toBeUndefined()
    expect(malformed.exclusions.map(item => item.reasons)).toEqual([['invalid_candidate'], ['invalid_candidate']])
    expect(() => routeAcpProfile([], null as unknown as AcpProfileRoutingRequest)).toThrow(/request must be an object/i)
  })
})
