export const MAX_ACP_ROUTING_CANDIDATES = 128
const COST_SOURCES = new Set(['provider_price_table', 'operator_declared', 'local_execution', 'subscription'])
export type AcpComplexityLevel = 1 | 2 | 3 | 4

export type AcpProfileIdentity = Readonly<{
  vendor?: string
  model?: string
  executableDigest?: string
}>

export type AcpCostEvidence = Readonly<{
  id: string
  source: string
  amountUsdPerDispatch: number
  validUntil: string
}>

export type AcpProfileRoutingCandidate = Readonly<{
  profileId: string
  provider: string
  capabilities: readonly string[]
  supportedComplexity: readonly AcpComplexityLevel[]
  protocol: string
  identity?: AcpProfileIdentity
  authenticationStatus?: 'verified' | 'not_required'
  authorized?: boolean
  available?: boolean
  costUsdPerDispatch?: number
  costSource?: string
  costEvidence?: AcpCostEvidence
}>

export type AcpProfileRoutingRequest = Readonly<{
  taskType: string
  complexity: AcpComplexityLevel
  costCeilingUsd: number
  mode: 'executor' | 'independent_auditor'
  forbiddenIdentities?: readonly AcpProfileIdentity[]
}>

export type AcpProfileRoutingExclusionReason =
  | 'invalid_candidate'
  | 'invalid_profile_id'
  | 'invalid_provider'
  | 'unsupported_capability'
  | 'unsupported_complexity'
  | 'unsupported_protocol'
  | 'authentication_unverified'
  | 'authorization_unknown_or_denied'
  | 'availability_unknown_or_unavailable'
  | 'missing_identity'
  | 'reviewer_identity_unverified'
  | 'same_identity'
  | 'unknown_or_invalid_cost'
  | 'cost_source_missing'
  | 'cost_evidence_missing'
  | 'cost_evidence_mismatch'
  | 'over_cost_ceiling'

export type AcpProfileRoutingExclusion = Readonly<{
  profileId?: string
  reasons: readonly AcpProfileRoutingExclusionReason[]
}>

export type AcpProfileRoutingResult = Readonly<{
  selected?: AcpProfileRoutingCandidate
  eligible: readonly AcpProfileRoutingCandidate[]
  exclusions: readonly AcpProfileRoutingExclusion[]
  independenceStatus?: 'not_established' | 'declared_distinct_only'
}>

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function hasIdentity(identity: AcpProfileIdentity | undefined): identity is AcpProfileIdentity {
  return !!identity && typeof identity === 'object' && !Array.isArray(identity) &&
    [identity.vendor, identity.model, identity.executableDigest].some(nonEmpty)
}

function hasReviewerIdentity(identity: AcpProfileIdentity | undefined): identity is AcpProfileIdentity & { vendor: string; model: string } {
  return nonEmpty(identity?.vendor) && nonEmpty(identity?.model)
}

function sameIdentity(left: AcpProfileIdentity, right: AcpProfileIdentity): boolean {
  if (nonEmpty(left.executableDigest) && nonEmpty(right.executableDigest) &&
      left.executableDigest.trim().toLowerCase() === right.executableDigest.trim().toLowerCase()) return true
  return nonEmpty(left.vendor) && nonEmpty(right.vendor) &&
    nonEmpty(left.model) && nonEmpty(right.model) &&
    left.vendor.trim().toLowerCase() === right.vendor.trim().toLowerCase() &&
    left.model.trim().toLowerCase() === right.model.trim().toLowerCase()
}

/** Pure policy selection. Candidate declarations are inputs, not verified runtime facts. */
export function routeAcpProfile(
  candidates: readonly AcpProfileRoutingCandidate[],
  request: AcpProfileRoutingRequest,
): AcpProfileRoutingResult {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new TypeError('ACP routing request must be an object')
  if (!Array.isArray(candidates)) throw new TypeError('ACP routing candidates must be an array')
  if (candidates.length > MAX_ACP_ROUTING_CANDIDATES) {
    throw new RangeError(`ACP routing candidate limit exceeded (${MAX_ACP_ROUTING_CANDIDATES})`)
  }
  if (!nonEmpty(request.taskType) || ![1, 2, 3, 4].includes(request.complexity) ||
      !Number.isFinite(request.costCeilingUsd) || request.costCeilingUsd < 0 ||
      (request.mode !== 'executor' && request.mode !== 'independent_auditor')) {
    throw new TypeError('invalid ACP routing request')
  }
  if (request.mode === 'independent_auditor' &&
      (!Array.isArray(request.forbiddenIdentities) || request.forbiddenIdentities.length === 0 ||
       request.forbiddenIdentities.length > MAX_ACP_ROUTING_CANDIDATES ||
       request.forbiddenIdentities.some(identity => !hasReviewerIdentity(identity)))) {
    throw new TypeError('independent auditor routing requires declared executor vendor and model identities')
  }

  const exclusions: AcpProfileRoutingExclusion[] = []
  const eligible: AcpProfileRoutingCandidate[] = []
  // Reject every declaration of an ambiguous profile, including the first.
  // Discovery order must not decide which identity or price is authorized.
  const idCounts = new Map<string, number>()
  for (const candidate of candidates) {
    if (candidate && nonEmpty(candidate.profileId)) idCounts.set(candidate.profileId, (idCounts.get(candidate.profileId) ?? 0) + 1)
  }
  for (const rawCandidate of candidates) {
    const reasons: AcpProfileRoutingExclusionReason[] = []
    if (!rawCandidate || typeof rawCandidate !== 'object' || Array.isArray(rawCandidate)) {
      exclusions.push({ reasons: ['invalid_candidate'] })
      continue
    }
    const candidate = rawCandidate as AcpProfileRoutingCandidate
    if (!nonEmpty(candidate.profileId)) reasons.push('invalid_profile_id')
    else if (idCounts.get(candidate.profileId) !== 1) reasons.push('invalid_profile_id')
    if (!nonEmpty(candidate.provider)) reasons.push('invalid_provider')
    if (!Array.isArray(candidate.capabilities) || !candidate.capabilities.includes(request.taskType)) reasons.push('unsupported_capability')
    if (!Array.isArray(candidate.supportedComplexity) || !candidate.supportedComplexity.includes(request.complexity)) reasons.push('unsupported_complexity')
    if (candidate.protocol !== 'acp') reasons.push('unsupported_protocol')
    if (candidate.authenticationStatus !== 'verified' && candidate.authenticationStatus !== 'not_required') reasons.push('authentication_unverified')
    if (candidate.authorized !== true) reasons.push('authorization_unknown_or_denied')
    if (candidate.available !== true) reasons.push('availability_unknown_or_unavailable')
    if (!hasIdentity(candidate.identity)) reasons.push('missing_identity')
    if (request.mode === 'independent_auditor' && !hasReviewerIdentity(candidate.identity)) {
      reasons.push('reviewer_identity_unverified')
    }
    if (hasIdentity(candidate.identity) &&
        (request.forbiddenIdentities ?? []).some(identity => hasIdentity(identity) && sameIdentity(candidate.identity!, identity))) {
      reasons.push('same_identity')
    }
    if (typeof candidate.costUsdPerDispatch !== 'number' || !Number.isFinite(candidate.costUsdPerDispatch) || candidate.costUsdPerDispatch < 0) {
      reasons.push('unknown_or_invalid_cost')
    } else if (candidate.costUsdPerDispatch > request.costCeilingUsd) {
      reasons.push('over_cost_ceiling')
    }
    if (!COST_SOURCES.has(candidate.costSource ?? '')) reasons.push('cost_source_missing')
    const evidence = candidate.costEvidence
    if (!evidence || !nonEmpty(evidence.id)) reasons.push('cost_evidence_missing')
    else if (evidence.source !== candidate.costSource || evidence.amountUsdPerDispatch !== candidate.costUsdPerDispatch ||
        !nonEmpty(evidence.validUntil) || !Number.isFinite(Date.parse(evidence.validUntil)) || Date.parse(evidence.validUntil) <= Date.now()) {
      reasons.push('cost_evidence_mismatch')
    }

    if (reasons.length) exclusions.push({ profileId: nonEmpty(candidate.profileId) ? candidate.profileId : undefined, reasons })
    else eligible.push(candidate)
  }

  eligible.sort((a, b) => a.costUsdPerDispatch! - b.costUsdPerDispatch! ||
    (a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0))
  const selected = eligible[0]
  return { selected, eligible, exclusions,
    ...(request.mode === 'independent_auditor' ? {independenceStatus: selected ? 'declared_distinct_only' : 'not_established'} : {}) }
}
