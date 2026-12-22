import { diffLines } from 'diff'

export type ProposalDiffLine = {kind: 'added' | 'removed' | 'context'; oldLine: number | null; newLine: number | null; text: string}
export type ProposalDiff = {lines: ProposalDiffLine[]; added: number; removed: number; truncated: boolean}

export function proposalDiff(before: string, after: string): ProposalDiff {
  if (before.length + after.length > 128 * 1024) return {lines: [], added: 0, removed: 0, truncated: true}
  if (before.split('\n').length + after.split('\n').length > 4_000) return {lines: [], added: 0, removed: 0, truncated: true}
  let oldLine = 1
  let newLine = 1
  const lines: ProposalDiffLine[] = []
  let added = 0
  let removed = 0
  for (const part of diffLines(before, after)) {
    const values = part.value.split('\n')
    if (values.at(-1) === '') values.pop()
    const kind = part.added ? 'added' : part.removed ? 'removed' : 'context'
    for (const text of values) {
      lines.push({kind, oldLine: kind === 'added' ? null : oldLine, newLine: kind === 'removed' ? null : newLine, text})
      if (kind !== 'added') oldLine++
      if (kind !== 'removed') newLine++
      if (kind === 'added') added++
      if (kind === 'removed') removed++
    }
  }
  return {lines, added, removed, truncated: false}
}

export function formatProposalDiff(diff: ProposalDiff): string {
  return diff.lines.map(line => `${line.oldLine ?? '–'}:${line.newLine ?? '–'} ${line.kind === 'added' ? '+ ADICIONADA' : line.kind === 'removed' ? '− REMOVIDA' : '  CONTEXTO'} ${line.text}`)
    .join('\n')
}
