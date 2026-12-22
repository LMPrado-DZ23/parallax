import { describe, expect, it } from 'vitest'
import { formatProposalDiff, proposalDiff } from './proposal-diff'

describe('proposalDiff', () => {
  it('labels additions and removals with line numbers without relying on color', () => {
    const result = proposalDiff('alpha\nold\nomega\n', 'alpha\nnew\nomega\n')
    expect(result.added).toBe(1)
    expect(result.removed).toBe(1)
    expect(result.truncated).toBe(false)
    expect(result.lines).toEqual([
      {kind: 'context', oldLine: 1, newLine: 1, text: 'alpha'},
      {kind: 'removed', oldLine: 2, newLine: null, text: 'old'},
      {kind: 'added', oldLine: null, newLine: 2, text: 'new'},
      {kind: 'context', oldLine: 3, newLine: 3, text: 'omega'},
    ])
    expect(formatProposalDiff(result)).toBe('1:1   CONTEXTO alpha\n2:– − REMOVIDA old\n–:2 + ADICIONADA new\n3:3   CONTEXTO omega')
  })

  it('handles empty files and appends without dropping final unterminated lines', () => {
    expect(proposalDiff('', 'one').lines).toEqual([{kind: 'added', oldLine: null, newLine: 1, text: 'one'}])
    expect(proposalDiff('one', 'one\ntwo').lines.at(-1)).toEqual({kind: 'added', oldLine: null, newLine: 2, text: 'two'})
  })

  it('keeps oversized proposals out of the renderer diff tree', () => {
    const result = proposalDiff('x'.repeat(70_000), 'y'.repeat(70_000))
    expect(result.truncated).toBe(true)
    expect(result.lines).toEqual([])
  })
})
