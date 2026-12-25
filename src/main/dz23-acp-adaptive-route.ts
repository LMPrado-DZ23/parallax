import { missionTaskComplexitySignals } from '../../integrations/agents-runtime/src/mission-dag.js'
import { classifyComplexity } from '../../integrations/agents-runtime/src/routing-complexity.js'
import type { AcpProfileRoutingCandidate } from './dz23-acp-profile-routing'
import { routeAcpProfile } from './dz23-acp-profile-routing'
import { missionTaskType } from '../shared/mission-task-types'

const COST_CEILING_USD = 0.1

export interface AcpAdaptiveCandidateInput {
  profileId: string
  declaredVendor: string
  declaredModel: string
  executableDigest?: string
  capabilities: readonly string[]
  supportedComplexity: readonly (1 | 2 | 3 | 4)[]
  costSource: string
  usdPerDispatch: number
  evidenceReference: string
  validUntil: string
  available: boolean
}

export interface AcpAdaptiveRoute {
  profileId: string
  complexity: 1 | 2 | 3 | 4
  score: number
  signals: Record<string, number>
  unknownSignals: string[]
  highRiskSignals: string[]
  costUsdPerDispatch: number
  costSource: string
  evidenceReference: string
  identity: {vendor: string; model: string; executableDigest?: string}
  exclusions: readonly {profileId?: string; reasons: readonly string[]}[]
}

export interface AcpAdaptiveMissionRoute {
  executor: AcpAdaptiveRoute
  escalation?: AcpAdaptiveRoute
  reviewer: AcpAdaptiveRoute
  reviewerIndependence: 'declared_distinct_only'
  declaredMaximumMissionCostUsd: number
}

function candidatesFrom(input: readonly AcpAdaptiveCandidateInput[]): AcpProfileRoutingCandidate[] {
  return input.map(candidate => ({
    profileId: candidate.profileId,
    provider: candidate.declaredVendor,
    capabilities: candidate.capabilities,
    supportedComplexity: candidate.supportedComplexity,
    protocol: 'acp',
    identity: {vendor: candidate.declaredVendor, model: candidate.declaredModel,
      ...(candidate.executableDigest ? {executableDigest: candidate.executableDigest} : {})},
    // ACP containers are offline and receive no provider credentials. This is a
    // verified transport constraint, not verification of the agent's model.
    authenticationStatus: 'not_required',
    authorized: true,
    available: candidate.available,
    costUsdPerDispatch: candidate.usdPerDispatch,
    costSource: candidate.costSource,
    costEvidence: {id: candidate.evidenceReference, source: candidate.costSource,
      amountUsdPerDispatch: candidate.usdPerDispatch, validUntil: candidate.validUntil},
  }))
}

function assessValidatedMission(input: {
  goal: string
  acceptanceCriteria: readonly string[]
  plan: {nodes: readonly {depends_on: readonly string[]; title?: unknown; prompt?: unknown; role?: unknown; task_type?: unknown; output_schema?: unknown}[]}
}) {
  // Only structural fields from the server-created, validated mission envelope
  // are counted. Missing tool, file-scope, ambiguity and prior-failure fields
  // stay unknown, so they cannot make a task look simpler than it is.
  const signals = {
    steps: input.plan.nodes.length,
    constraints: input.acceptanceCriteria.length,
    dependencies: input.plan.nodes.reduce((total, node) => total + node.depends_on.length, 0),
    // These values do not exist in the admitted envelope. Omitting them makes
    // the classifier record them as unknown and prevents an unjustified L1.
  }
  // Inspect each node independently with the same bounded policy used by the DAG.
  // Keep the mission criteria in scope even when a node omits them.
  const missionRisk = missionTaskComplexitySignals({id: 'validated-mission', title: 'Validated mission',
    prompt: input.acceptanceCriteria.join('\n'), depends_on: []}, 1, input.goal).highRiskSignals
  const riskSignals = [...new Set([...missionRisk, ...input.plan.nodes.flatMap((node, index) =>
    missionTaskComplexitySignals({id: `validated-node-${index}`, title: typeof node.title === 'string' ? node.title : '',
      prompt: typeof node.prompt === 'string' ? node.prompt : '', depends_on: node.depends_on}, 1, input.goal).highRiskSignals)])]
  const assessment = classifyComplexity({...signals, highRiskSignals: riskSignals})
  return {signals: {...signals, unknownSignals: assessment.unknownSignals}, assessment, riskSignals}
}

/** Choose an ACP profile for a bounded, validated mission task using saved declarations and runtime-verified availability. */
export function selectAcpAdaptiveMissionRoutes(input: {
  candidates: readonly AcpAdaptiveCandidateInput[]
  goal: string
  acceptanceCriteria: readonly string[]
  plan: {nodes: readonly {depends_on: readonly string[]; title?: unknown; prompt?: unknown; role?: unknown; task_type?: unknown; output_schema?: unknown}[]}
}): AcpAdaptiveMissionRoute {
  if (!input || typeof input !== 'object' || !Array.isArray(input.candidates) || input.candidates.length < 2 || input.candidates.length > 64
      || typeof input.goal !== 'string' || !input.goal.trim() || input.goal.length > 8000
      || !Array.isArray(input.acceptanceCriteria) || input.acceptanceCriteria.length > 10
      || input.acceptanceCriteria.some(item => typeof item !== 'string' || !item.trim() || item.length > 2000)
      || !input.plan || !Array.isArray(input.plan.nodes) || input.plan.nodes.length < 1 || input.plan.nodes.length > 30
      || input.plan.nodes.some(node => !node || !Array.isArray(node.depends_on)
        || (node.prompt !== undefined && typeof node.prompt !== 'string')
        || (node.title !== undefined && typeof node.title !== 'string'))) {
    throw new TypeError('Invalid adaptive ACP mission routing input')
  }
  const assessment = assessValidatedMission({goal: input.goal.trim(), acceptanceCriteria: input.acceptanceCriteria, plan: input.plan})
  // The fallback is conditional on one verified pre-effect failure. Its
  // capability requirement must include that failure in the ROUTE-01 score.
  const fallbackAssessment = classifyComplexity({...assessment.signals, priorFailures: 1,
    highRiskSignals: assessment.riskSignals})
  const workers = input.plan.nodes.filter(node => node.role !== 'reviewer')
  const taskTypes = new Set(workers.map(node => node.role === undefined && node.task_type === undefined
    ? 'code' : missionTaskType(node.role ?? 'worker', node.task_type)))
  if (taskTypes.size > 1 || taskTypes.has('review')) throw new TypeError('ACP mission requires one executor task type')
  const taskType = [...taskTypes][0] ?? 'code'
  // Structured tasks may send one correction in the same session. Account for
  // every task, including independent reviews, before authorizing any route.
  const reviewers = input.plan.nodes.filter(node => node.role === 'reviewer')
  const dispatches = (nodes: typeof workers) => nodes.reduce((sum, node) => sum + (node.output_schema === undefined ? 1 : 2), 0)
  const workerDispatches = dispatches(workers)
  const reviewerDispatches = dispatches(reviewers)
  if (!workers.length || !reviewers.length) throw new TypeError('ACP mission requires executor and reviewer tasks')
  const baseCost = (executor: AcpProfileRoutingCandidate, reviewer: AcpProfileRoutingCandidate) =>
    executor.costUsdPerDispatch! * workerDispatches + reviewer.costUsdPerDispatch! * reviewerDispatches
  const fallbackCost = (candidate: AcpProfileRoutingCandidate) => candidate.costUsdPerDispatch! * workerDispatches
  // Candidate order is not part of the adaptive request identity. Canonicalize
  // it before both route selection and exclusions are produced so a retried
  // mission cannot acquire a different decision hash merely from input order.
  const orderedCandidates = [...input.candidates].sort((left, right) =>
    left.profileId < right.profileId ? -1 : left.profileId > right.profileId ? 1 : 0)
  // Ambiguity is a property of the original pool. Filtering a candidate for
  // a particular role must never make its duplicate appear unique again.
  const profileCounts = new Map<string, number>()
  for (const candidate of orderedCandidates) profileCounts.set(candidate.profileId, (profileCounts.get(candidate.profileId) ?? 0) + 1)
  const uniqueDeclarations = orderedCandidates.filter(candidate => profileCounts.get(candidate.profileId) === 1)
  const candidates = candidatesFrom(uniqueDeclarations)
  const executorResult = routeAcpProfile(candidates, {taskType, complexity: assessment.assessment.level,
    costCeilingUsd: COST_CEILING_USD, mode: 'executor'})
  if (!executorResult.selected) throw Object.assign(new Error('No eligible ACP executor profile meets the complexity, availability and declared cost policy'),
    {code: 'acp_route_unavailable', exclusions: executorResult.exclusions})
  const distinctReviewer = (forbidden: AcpProfileRoutingCandidate[], complexity = assessment.assessment.level) => routeAcpProfile(candidates, {
    taskType: 'review', complexity, costCeilingUsd: COST_CEILING_USD,
    mode: 'independent_auditor', forbiddenIdentities: forbidden.map(item => item.identity!).filter(Boolean),
  })
  // Reserve an independent reviewer within the total budget before choosing an
  // executor. The cheapest executor alone can be the only eligible reviewer.
  const excludedIds = new Set(executorResult.exclusions.map(item => item.profileId))
  const eligibleExecutors = candidates.filter(candidate => !excludedIds.has(candidate.profileId)
    && candidate.identity?.vendor?.trim() && candidate.identity.model?.trim())
    .sort((a,b) => a.costUsdPerDispatch! - b.costUsdPerDispatch! || (a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0))
  const executor = eligibleExecutors.find(candidate => {
    const audit = distinctReviewer([candidate]).selected
    return audit && baseCost(candidate, audit) <= COST_CEILING_USD
  })
  if (!executor && eligibleExecutors.some(candidate => {
    const audit = distinctReviewer([candidate]).selected
    return audit && baseCost(candidate, audit) > COST_CEILING_USD
  })) throw Object.assign(new Error('No eligible ACP executor and reviewer pair is within the mission cost ceiling'),
    {code:'acp_route_cost_ceiling_exceeded'})
  if (!executor) throw Object.assign(new Error('No eligible ACP reviewer with a declared distinct identity is available within the mission cost ceiling'),
    {code: 'acp_reviewer_route_unavailable', exclusions: executorResult.exclusions})
  const primaryDeclaration = orderedCandidates.find(candidate => candidate.profileId === executor.profileId)!
  const primaryCeiling = Math.max(...primaryDeclaration.supportedComplexity)
  const fallbackCandidates = candidates.filter(candidate => {
    const declaration = orderedCandidates.find(item => item.profileId === candidate.profileId)!
    return candidate.profileId !== executor.profileId
      && Math.max(...declaration.supportedComplexity) > primaryCeiling
      && declaration.supportedComplexity.includes(fallbackAssessment.level)
  })
  const fallbackResult = fallbackCandidates.length
    ? routeAcpProfile(fallbackCandidates, {taskType, complexity: fallbackAssessment.level,
      costCeilingUsd: COST_CEILING_USD, mode: 'executor', forbiddenIdentities: [executor.identity!]})
    : undefined
  // A cheaper fallback may consume the only independent reviewer. Search the
  // eligible fallback list for a complete, affordable route before dropping it.
  const escalationCandidate = fallbackResult?.eligible?.find(candidate => {
    const audit = distinctReviewer([executor, candidate], fallbackAssessment.level).selected
    return audit && baseCost(executor, audit) + fallbackCost(candidate) <= COST_CEILING_USD
  })
  let escalation = escalationCandidate?.identity?.vendor && escalationCandidate.identity.model
    ? escalationCandidate : undefined
  let reviewerResult = distinctReviewer([executor, ...(escalation ? [escalation] : [])],
    escalation ? fallbackAssessment.level : assessment.assessment.level)
  let reviewer = reviewerResult.selected
  // The fallback is optional. Drop it when we cannot reserve a distinct auditor
  // or when the declared worst-case total exceeds the owner-authorized ceiling.
  if (escalation && (!reviewer?.identity?.vendor || !reviewer.identity.model
      || baseCost(executor, reviewer) + fallbackCost(escalation) > COST_CEILING_USD)) {
    escalation = undefined
    reviewerResult = distinctReviewer([executor])
    reviewer = reviewerResult.selected
  }
  if (!reviewer || !reviewer.identity?.vendor || !reviewer.identity.model) {
    throw Object.assign(new Error('No eligible ACP reviewer with a declared distinct identity is available'),
      {code: 'acp_reviewer_route_unavailable', exclusions: reviewerResult.exclusions})
  }
  const declaredMaximumMissionCostUsd = baseCost(executor, reviewer)
    + (escalation ? fallbackCost(escalation) : 0)
  if (declaredMaximumMissionCostUsd > COST_CEILING_USD) {
    throw Object.assign(new Error('Declared ACP mission cost exceeds the authorized ceiling'), {code: 'acp_route_cost_ceiling_exceeded'})
  }
  const toRoute = (profile: AcpProfileRoutingCandidate): AcpAdaptiveRoute => {
    const selectedAssessment = escalation && (profile === escalation || profile === reviewer)
      ? fallbackAssessment : assessment.assessment
    return ({
    profileId: profile.profileId,
    complexity: selectedAssessment.level,
    score: selectedAssessment.score,
    signals: selectedAssessment.signals,
    unknownSignals: selectedAssessment.unknownSignals,
    highRiskSignals: selectedAssessment.highRiskSignals,
    costUsdPerDispatch: profile.costUsdPerDispatch!,
    costSource: profile.costSource!,
    evidenceReference: orderedCandidates.find(candidate => candidate.profileId === profile.profileId)!.evidenceReference,
    identity: {vendor: profile.identity!.vendor!, model: profile.identity!.model!,
      ...(profile.identity?.executableDigest ? {executableDigest: profile.identity.executableDigest} : {})},
    exclusions: profile === executor ? executorResult.exclusions : profile === escalation
      ? (fallbackResult?.exclusions ?? []) : reviewerResult.exclusions,
    })
  }
  return {executor: toRoute(executor),
    ...(escalation ? {escalation: toRoute(escalation)} : {}),
    reviewer: toRoute(reviewer), reviewerIndependence: 'declared_distinct_only',
    declaredMaximumMissionCostUsd}
}
