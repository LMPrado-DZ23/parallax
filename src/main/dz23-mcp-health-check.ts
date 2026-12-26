import { validateDz23McpModelVerification, type ValidatedDz23McpModelVerification } from './dz23-mcp-model-verification'
import type { HealthCheckReceiptResult, HealthCheckReceiptStore } from './dz23-mcp-health-check-receipts'
import { selectDz23HealthCheckTargets } from './dz23-health-check-selection'

/** A bounded batch of explicit model checks. No credentials or network are accessed during planning. */
export function planDz23HealthCheck(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid health check')
  const input = value as Record<string, unknown>
  if (Object.keys(input).some(key => !['targets', 'estimated_budget_usd', 'confirm_billable'].includes(key))
      || input.confirm_billable !== true || !Array.isArray(input.targets) || input.targets.length < 1 || input.targets.length > 7
      || typeof input.estimated_budget_usd !== 'number' || !Number.isFinite(input.estimated_budget_usd)
      || input.estimated_budget_usd <= 0 || input.estimated_budget_usd > 0.10) throw new TypeError('Invalid health check limits')
  const targets = input.targets.map(validateDz23McpModelVerification)
  const identities = targets.map(target => `${target.providerId}:${target.model}`)
  if (new Set(identities).size !== targets.length || new Set(targets.map(target => target.requestId.toLowerCase())).size !== targets.length) {
    throw new TypeError('Duplicate health check target or request id')
  }
  // The input estimate is illustrative. Actual usage and provider charges can differ.
  const estimates = targets.map(target => (10 * target.inputPricePerMillionUsd + target.maxOutputTokens * target.outputPricePerMillionUsd) / 1_000_000)
  const estimatedCostUsd = estimates.reduce((sum, cost) => sum + cost, 0)
  if (estimatedCostUsd > input.estimated_budget_usd) throw new RangeError('Health check exceeds the declared estimated budget')
  return {targets, estimates, estimatedCostUsd, budgetUsd: input.estimated_budget_usd}
}

type VerifiedHealthResult = Extract<HealthCheckReceiptResult['results'][number], {status:'verified'}>['result']

export async function runDz23HealthCheck<T extends VerifiedHealthResult>(value: unknown,
  consent: (disclosure: {message: string; detail: string}) => Promise<boolean>,
  execute: (target: ValidatedDz23McpModelVerification, signal?: AbortSignal, budgetUsd?:number) => Promise<T>, signal?: AbortSignal) {
  const plan = planDz23HealthCheck(value)
  signal?.throwIfAborted()
  const detail = [
    ...plan.targets.map((target, index) => `${target.providerId}:${target.model} em ${target.baseURL} (${target.authSource}, até ${target.maxOutputTokens} tokens de saída, timeout ${target.timeoutMs} ms), tarifas entrada/saída US$ ${target.inputPricePerMillionUsd}/${target.outputPricePerMillionUsd} por 1M, estimativa US$ ${plan.estimates[index].toFixed(8)}`),
    `Estimativa total US$ ${plan.estimatedCostUsd.toFixed(8)}; limite estimado US$ ${plan.budgetUsd.toFixed(8)}.`,
    'Cada alvo pode gerar cobrança. Tarifas e uso reais podem diferir. Cada chamada é executada uma vez, sem repetição automática.',
  ].join('\n')
  if (!await consent({message:'Autorizar uma verificação faturável para estes modelos?', detail})) return {status:'cancelled' as const, results:[]}
  const results: Array<{target:string; status:'verified'; result:T} | {target:string; status:'failed'}> = []
  for (const target of plan.targets) {
    if (signal?.aborted) return {status:'cancelled' as const, results}
    const identity = `${target.providerId}:${target.model}`
    try { results.push({target:identity, status:'verified', result:await execute(target, signal, plan.budgetUsd)}) }
    catch {
      if (signal?.aborted) return {status:'cancelled' as const, results}
      results.push({target:identity, status:'failed'})
    }
    if (signal?.aborted) return {status:'cancelled' as const, results}
  }
  return {status:'completed' as const, results}
}

/** Durable receipt binding prevents replay after a process restart. */
export function createDz23HealthCheckSession(store:HealthCheckReceiptStore) {
  return (value:unknown, consent:Parameters<typeof runDz23HealthCheck>[1],
    execute:Parameters<typeof runDz23HealthCheck<VerifiedHealthResult>>[2], signal?:AbortSignal) => {
    const selected=selectDz23HealthCheckTargets(value)
    const plan=planDz23HealthCheck(selected)
    return store.run({requestIds:plan.targets.map(target=>target.requestId),plan},
      ()=>runDz23HealthCheck(selected,consent,execute,signal),signal)
  }
}
