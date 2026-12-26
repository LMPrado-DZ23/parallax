type RecordValue = Record<string, unknown>

function record(value: unknown): value is RecordValue {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

/** Human-readable view of the AI Bridge consensus result. Unknown results stay in JSON. */
export function formatConsensus(result: unknown): string | null {
  if (!record(result) || result.schema !== 'ai_bridge.consensus/v1' || result.auto_merge !== false ||
      result.requires_human_approval !== true || !['unverified','rejected','divergent','insufficient'].includes(String(result.decision)) ||
      !Array.isArray(result.reviewers) || !Array.isArray(result.divergences) || !Array.isArray(result.findings) ||
      !record(result.counts) || typeof result.reason !== 'string') return null
  const counts = result.counts
  if (['approve','reject','abstain'].some(key => !Number.isInteger(counts[key]) || Number(counts[key]) < 0)) return null
  const lines = [`Consenso — ${String(result.decision)}`, '', result.reason, '',
    `Revisores: ${result.reviewers.length}`,
    `Votos: aprovar ${counts.approve} · reprovar ${counts.reject} · abster ${counts.abstain}`]
  if (typeof result.consensus_confidence === 'number' && Number.isFinite(result.consensus_confidence)) {
    lines.push(`Confiança mínima entre votantes: ${result.consensus_confidence}`)
  }
  lines.push('Merge automático: não. Decisão humana obrigatória.')
  if (result.divergences.length) {
    lines.push('', 'Divergências')
    for (const item of result.divergences) {
      if (!record(item) || !Array.isArray(item.between) || item.between.length !== 2 ||
          !Array.isArray(item.verdicts) || item.verdicts.length !== 2 ||
          [...item.between, ...item.verdicts].some(value => typeof value !== 'string')) return null
      lines.push(`- ${item.between[0]} (${item.verdicts[0]}) × ${item.between[1]} (${item.verdicts[1]})`)
    }
  }
  if (result.findings.length) {
    lines.push('', 'Achados agregados')
    for (const finding of result.findings) {
      if (!record(finding) || typeof finding.file !== 'string' || !Number.isInteger(finding.line) ||
          Number(finding.line) < 1 || typeof finding.severity !== 'string' || typeof finding.evidence !== 'string') return null
      lines.push(`- [${finding.severity}] ${finding.file}:${finding.line} — ${finding.evidence}`)
      if (typeof finding.origin === 'string' && finding.origin) lines.push(`  Origem: ${finding.origin}`)
      if (typeof finding.remediation === 'string' && finding.remediation) lines.push(`  Correção: ${finding.remediation}`)
      if (typeof finding.line_status === 'string') lines.push(`  Verificação da linha: ${finding.line_status}`)
    }
  }
  return lines.join('\n')
}
