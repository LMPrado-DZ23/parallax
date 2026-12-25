import {createHash} from 'node:crypto'
import {describe, expect, it} from 'vitest'
import type {Dz23MissionStatus} from '../shared/bridge'
import {createStagedProposalReviewExport, saveStagedProposalReviewBundle} from './dz23-proposal-export'

function sha(content: string): string { return createHash('sha256').update(content).digest('hex') }

describe('proposal path validation', () => {
  it('rejects case-insensitive duplicates across tasks', () => {
    const value = status()
    value.staged_proposals.push({task_id:'task-b', title:'Other task', changes:[{...value.staged_proposals[0]!.changes[0]!, path:'SRC/File.ts'}]})
    expect(() => createStagedProposalReviewExport(value, value.proposal_digest!)).toThrow(/mesmo caminho/)
  })
  it.each(['C:/outside.ts', 'src/file.ts:stream', 'src/CON.txt', 'src/file. ', '../outside'])('rejects ambiguous path %s', path => {
    const value = status()
    value.staged_proposals[0]!.changes[0]!.path = path
    expect(() => createStagedProposalReviewExport(value, value.proposal_digest!)).toThrow(/caminho.*inválido/)
  })
})
function status(base = 'before\n', proposed = 'after\n'): Dz23MissionStatus {
  return {
    project_id: 'project-a', mission_id: 'mission-a', status: 'completed', goal: '', next_action: '',
    job_receipts: [], job_receipts_truncated: false, proposal_digest: 'a'.repeat(64),
    staged_proposals: [{task_id: 'task-a', title: 'Update file', changes: [{path: 'src/file.ts', baseSha256: sha(base), stagedSha256: sha(proposed), baseContent: base, content: proposed}]}],
    counts: {acceptance_criteria: 0, completed_tasks: 1, active_tasks: 0, blocked_tasks: 0}, usage: null,
    active_reservations: {count: 0, calls: 0, tokens: 0, reserved_cost_usd: 0}, provider_quota: 'not_reported',
  }
}

describe('createStagedProposalReviewExport', () => {
  it('exports an explicitly unapplied review bundle with both versions, hashes, and a unified diff', () => {
    const result = JSON.parse(createStagedProposalReviewExport(status(), 'a'.repeat(64)))
    expect(result.applied).toBe(false)
    expect(result.warning).toMatch(/não altera o projeto/)
    expect(result.changes[0]).toMatchObject({path: 'src/file.ts', base_content: 'before\n', proposed_content: 'after\n'})
    expect(result.changes[0].unified_diff).toContain('--- a/src/file.ts')
    expect(result.changes[0].unified_diff).toContain('-before')
    expect(result.changes[0].unified_diff).toContain('+after')
  })

  it('rejects stale digests and missing baseline content', () => {
    expect(() => createStagedProposalReviewExport(status(), 'b'.repeat(64))).toThrow(/mudaram/)
    const missingBase = status()
    delete missingBase.staged_proposals[0].changes[0].baseContent
    expect(() => createStagedProposalReviewExport(missingBase, 'a'.repeat(64))).toThrow(/versão base/)
  })

  it('rejects unsafe paths and mismatched content hashes', () => {
    const unsafePath = status()
    unsafePath.staged_proposals[0].changes[0].path = '../outside'
    expect(() => createStagedProposalReviewExport(unsafePath, 'a'.repeat(64))).toThrow(/caminho/)
    const badHash = status()
    badHash.staged_proposals[0].changes[0].content = 'tampered'
    expect(() => createStagedProposalReviewExport(badHash, 'a'.repeat(64))).toThrow(/hash/)
  })

  it('reads the current mission before showing the save dialog and writes only after a chosen path', async () => {
    const events: string[] = []
    let written = ''
    const result = await saveStagedProposalReviewBundle({
      readStatus: async () => { events.push('read'); return status() }, expectedDigest: 'a'.repeat(64),
      choosePath: async () => { events.push('choose'); return 'review.json' },
      writeContent: async (path, content) => { events.push(`write:${path}`); written = content },
    })
    expect(result).toEqual({status: 'saved', path: 'review.json'})
    expect(events).toEqual(['read', 'choose', 'write:review.json'])
    expect(JSON.parse(written).applied).toBe(false)
  })

  it('does not offer a path for a nonterminal or stale mission and never writes on cancellation', async () => {
    let chosen = false
    let written = false
    const options = {readStatus: async () => status(), expectedDigest: 'a'.repeat(64),
      choosePath: async () => { chosen = true; return null }, writeContent: async () => { written = true }}
    const active = status(); active.status = 'running'
    await expect(saveStagedProposalReviewBundle({...options, readStatus: async () => active})).rejects.toThrow(/terminarem/)
    expect(chosen).toBe(false)
    await expect(saveStagedProposalReviewBundle({...options, expectedDigest: 'b'.repeat(64)})).rejects.toThrow(/mudaram/)
    expect(chosen).toBe(false)
    await expect(saveStagedProposalReviewBundle(options)).resolves.toEqual({status: 'canceled'})
    expect(written).toBe(false)
  })
})
