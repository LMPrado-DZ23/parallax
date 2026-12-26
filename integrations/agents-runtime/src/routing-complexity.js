const MAX_CANDIDATES = 256;
const MAX_SIGNAL_COUNT = 1_000_000;
const MAX_HIGH_RISK_SIGNALS = 64;
const HIGH_RISK_SIGNALS = new Set([
  'production_change', 'destructive_data_change', 'payment_or_fiscal',
  'security_boundary_change', 'sensitive_data', 'external_side_effect'
]);
const COMPLEXITY_LEVELS = new Set([1, 2, 3, 4]);
const COST_SOURCES = new Set(['provider_price_table', 'operator_declared', 'local_execution', 'subscription']);

export function estimateRoutingInputTokens(value) {
  return Math.ceil(String(value || '').length / 4) + 1500;
}

function boundedCount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_SIGNAL_COUNT ? value : null;
}

/** Deterministic workload estimate. This is descriptive and grants no permissions. */
export function classifyComplexity(input) {
  const signals = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const weights = {steps: 1, toolCalls: 2, filesTouched: 1, constraints: 1, dependencies: 2, ambiguity: 2, priorFailures: 3};
  const normalized = {};
  const unknownSignals = [];
  let score = 0;
  for (const key of Object.keys(weights)) {
    const value = boundedCount(signals[key]);
    if (value === null) unknownSignals.push(key);
    else { normalized[key] = value; score += value * weights[key]; }
  }
  const riskSignalsSupplied = Object.hasOwn(signals, 'highRiskSignals');
  const riskSignalsTruncated = Array.isArray(signals.highRiskSignals) && signals.highRiskSignals.length > MAX_HIGH_RISK_SIGNALS;
  const riskPrefix = Array.isArray(signals.highRiskSignals) ? signals.highRiskSignals.slice(0, MAX_HIGH_RISK_SIGNALS) : [];
  const riskSignalsValid = Array.isArray(signals.highRiskSignals) && riskPrefix.every(value => typeof value === 'string');
  const suppliedRiskSignals = riskPrefix.filter(value => typeof value === 'string');
  const highRisk = [...new Set(suppliedRiskSignals.filter(value => HIGH_RISK_SIGNALS.has(value)))].sort();
  const unknownRiskSignals = riskSignalsSupplied
    ? [...new Set(suppliedRiskSignals.filter(value => !HIGH_RISK_SIGNALS.has(value)))].sort()
    : [];
  if (!riskSignalsSupplied || !riskSignalsValid) unknownSignals.push('highRiskSignals');
  if (unknownRiskSignals.length) unknownSignals.push('unrecognizedHighRiskSignals');
  // Missing/invalid dimensions must not silently make a partially inspected job look simple.
  const hasMeasuredSignal = Object.keys(normalized).length > 0;
  const riskLevel = highRisk.length || unknownRiskSignals.length || riskSignalsTruncated ? 4 : score <= 2 ? 1 : score <= 6 ? 2 : score <= 14 ? 3 : 4;
  const level = !hasMeasuredSignal || unknownSignals.length ? Math.max(2, riskLevel) : riskLevel;
  return {level, score, highRiskSignals: highRisk, unknownRiskSignals, riskSignalsTruncated, signals: normalized, unknownSignals,
    permissionEffect: 'none'};
}

const present = value => value !== undefined && value !== null;

/** Select the first least-cost eligible candidate; equal costs retain input order. */
export function selectLeastCostCandidate({request, candidates} = {}) {
  const exclusions = [];
  if (!request || !['inference', 'agent'].includes(request.kind) ||
      typeof request.capability !== 'string' || !request.capability ||
      !COMPLEXITY_LEVELS.has(request.complexityLevel) ||
      typeof request.protocol !== 'string' || !request.protocol ||
      !Number.isFinite(request.maxCostUsdPerDispatch) || request.maxCostUsdPerDispatch < 0) {
    return {selected: null, eligible: [], exclusions: [{index: null, id: null, reason: 'invalid_request'}]};
  }
  if (!Array.isArray(candidates) || candidates.length > MAX_CANDIDATES) {
    return {selected: null, eligible: [], exclusions: [{index: null, id: null, reason: 'invalid_candidates'}]};
  }
  const idCounts = new Map();
  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate) &&
        typeof candidate.id === 'string' && candidate.id) {
      idCounts.set(candidate.id, (idCounts.get(candidate.id) || 0) + 1);
    }
  }
  const eligible = [];
  candidates.forEach((candidate, index) => {
    const reasons = [];
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) reasons.push('invalid_candidate');
    else {
      if (typeof candidate.id !== 'string' || !candidate.id || candidate.id.length > 128) reasons.push('invalid_id');
      else if (idCounts.get(candidate.id) > 1) reasons.push('duplicate_id');
      if (candidate.kind !== request.kind) reasons.push('kind_mismatch');
      if (!Array.isArray(candidate.capabilities) || !candidate.capabilities.includes(request.capability)) reasons.push('capability_missing');
      if (!Array.isArray(candidate.complexityLevels) || !candidate.complexityLevels.includes(request.complexityLevel)) reasons.push('complexity_unsupported');
      if (!Array.isArray(candidate.protocols) || !candidate.protocols.includes(request.protocol)) reasons.push('protocol_unsupported');
      if (candidate.authenticated !== true) reasons.push('not_authenticated');
      if (candidate.authorized !== true) reasons.push('not_authorized');
      if (candidate.available !== true) reasons.push('unavailable');
      if (!present(candidate.costUsdPerDispatch) || !Number.isFinite(candidate.costUsdPerDispatch) || candidate.costUsdPerDispatch < 0
          || !COST_SOURCES.has(candidate.costSource)) reasons.push('cost_unknown');
      else if (candidate.costUsdPerDispatch > request.maxCostUsdPerDispatch) reasons.push('cost_over_ceiling');
    }
    const id = candidate && typeof candidate === 'object' && typeof candidate.id === 'string' ? candidate.id : null;
    if (reasons.length) exclusions.push({index, id, reasons});
    else eligible.push({candidate, index});
  });
  eligible.sort((a, b) => a.candidate.costUsdPerDispatch - b.candidate.costUsdPerDispatch ||
    (a.candidate.id < b.candidate.id ? -1 : a.candidate.id > b.candidate.id ? 1 : 0));
  return {selected: eligible.length ? eligible[0].candidate : null,
    eligible: eligible.map(item => item.candidate), exclusions};
}
