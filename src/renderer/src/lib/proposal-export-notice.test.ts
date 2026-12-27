import {describe, expect, it} from 'vitest'
import {proposalExportNotice} from './proposal-export-notice'

describe('proposal export notice', () => {
  it('confirms the saved path without claiming proposals were applied', () => {
    expect(proposalExportNotice({status:'saved', path:'review.json'}))
      .toBe('Pacote de revisão salvo em review.json. Nenhuma proposta foi aplicada.')
  })

  it('reports cancellation using the bridge contract spelling', () => {
    expect(proposalExportNotice({status:'canceled'}))
      .toBe('Exportação cancelada; nenhum arquivo foi salvo.')
  })
})
