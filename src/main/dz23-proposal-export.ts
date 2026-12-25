import {createHash} from 'node:crypto'
import {createTwoFilesPatch} from 'diff'
import type {Dz23MissionStatus} from '../shared/bridge'
import {isPortableProposalPath, proposalPathKey} from './staged-proposal-path'

const TERMINAL_STATUSES = new Set(['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'superseded'])

export async function saveStagedProposalReviewBundle(options: {
  readStatus: () => Promise<Dz23MissionStatus>
  expectedDigest: string
  choosePath: () => Promise<string | null>
  writeContent: (path: string, content: string) => Promise<void>
}): Promise<{status: 'saved'; path: string} | {status: 'canceled'}> {
  const status = await options.readStatus()
  if (!TERMINAL_STATUSES.has(status.status)) throw new Error('Aguarde a missão e as tarefas terminarem antes de exportar as propostas.')
  const content = createStagedProposalReviewExport(status, options.expectedDigest)
  const path = await options.choosePath()
  if (!path) return {status: 'canceled'}
  await options.writeContent(path, content)
  return {status: 'saved', path}
}

export function createStagedProposalReviewExport(status: Dz23MissionStatus, expectedDigest: string): string {
  if (!/^[a-f0-9]{64}$/.test(expectedDigest) || status.proposal_digest !== expectedDigest) {
    throw new Error('As propostas staged mudaram. Atualize a missão antes de exportar.')
  }
  if (status.staged_proposals.length === 0) throw new Error('Não há propostas staged para exportar.')

  const seenPaths = new Set<string>()
  const changes = status.staged_proposals.flatMap(proposal => proposal.changes.map(change => {
    if (!isPortableProposalPath(change.path)) {
      throw new Error('O runtime retornou um caminho de proposta inválido.')
    }
    // Review bundles can be opened on Windows even when exported elsewhere.
    const key = proposalPathKey(change.path)
    if (seenPaths.has(key)) throw new Error('Duas propostas alteram o mesmo caminho. Resolva o conflito antes de exportar.')
    seenPaths.add(key)
    if (!/^[a-f0-9]{64}$/.test(change.baseSha256) || !/^[a-f0-9]{64}$/.test(change.stagedSha256)
        || hash(change.content) !== change.stagedSha256) {
      throw new Error('O runtime retornou uma proposta com hash inválido.')
    }
    if (change.baseContent === undefined || hash(change.baseContent) !== change.baseSha256) {
      throw new Error('Uma proposta não inclui uma versão base íntegra; exportação interrompida.')
    }
    return {
      task_id: proposal.task_id,
      task_title: proposal.title,
      path: change.path,
      base_sha256: change.baseSha256,
      proposed_sha256: change.stagedSha256,
      base_content: change.baseContent,
      proposed_content: change.content,
      unified_diff: createTwoFilesPatch(`a/${change.path}`, `b/${change.path}`, change.baseContent, change.content,
        `base ${change.baseSha256}`, `proposed ${change.stagedSha256}`, {context: 3}),
    }
  }))

  return `${JSON.stringify({
    format: 'parallax-staged-proposal-review',
    version: 1,
    applied: false,
    warning: 'Pacote de revisão não aplicado. unified_diff serve para revisão; confirme os hashes da base e obtenha autorização vigente antes de qualquer integração manual. Este arquivo não altera o projeto.',
    project_id: status.project_id,
    mission_id: status.mission_id,
    proposal_digest: status.proposal_digest,
    changes,
  }, null, 2)}\n`
}

function hash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}
