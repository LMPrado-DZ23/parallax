import { validateDz23McpModelVerification } from './dz23-mcp-model-verification'

/** Select only from explicitly supplied, priced candidates. No discovery or dispatch. */
export function selectDz23HealthCheckTargets(value:unknown):unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid health check')
  const input=value as Record<string,unknown>
  if (input.selection === undefined) return value
  if (Object.keys(input).some(key=>!['targets','selection','confirm_billable','estimated_budget_usd'].includes(key)))
    throw new TypeError('Invalid health check selection')
  const selection=input.selection
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) throw new TypeError('Invalid health check selection')
  const options=selection as Record<string,unknown>
  if (Object.keys(options).some(key=>!['mode','max_targets'].includes(key)) || options.mode!=='lowest_estimated_cost'
      || !Number.isSafeInteger(options.max_targets) || Number(options.max_targets)<1 || Number(options.max_targets)>7
      || input.confirm_billable!==true || typeof input.estimated_budget_usd!=='number'
      || !Number.isFinite(input.estimated_budget_usd) || input.estimated_budget_usd<=0 || input.estimated_budget_usd>0.10
      || !Array.isArray(input.targets) || input.targets.length<1 || input.targets.length>50)
    throw new TypeError('Invalid health check selection limits')
  const candidates=input.targets.map(raw=>{
    const target=validateDz23McpModelVerification(raw)
    return {raw, target, cost:(10*target.inputPricePerMillionUsd+target.maxOutputTokens*target.outputPricePerMillionUsd)/1_000_000}
  })
  const identities=candidates.map(({target})=>`${target.providerId}:${target.model}`)
  if (new Set(identities).size!==candidates.length || new Set(candidates.map(({target})=>target.requestId.toLowerCase())).size!==candidates.length)
    throw new TypeError('Duplicate health check target or request id')
  candidates.sort((a,b)=>a.cost-b.cost || `${a.target.providerId}:${a.target.model}`.localeCompare(`${b.target.providerId}:${b.target.model}`,'en'))
  const targets:unknown[]=[]
  let cost=0
  for (const candidate of candidates) {
    if (targets.length>=Number(options.max_targets)) break
    if (cost+candidate.cost>input.estimated_budget_usd) continue
    cost+=candidate.cost
    targets.push(candidate.raw)
  }
  if (!targets.length) throw new RangeError('No eligible health check target within budget')
  return {targets,confirm_billable:true,estimated_budget_usd:input.estimated_budget_usd}
}
