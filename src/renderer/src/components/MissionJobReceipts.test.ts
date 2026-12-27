import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MissionJobReceipts } from './MissionJobReceipts'

describe('mission job receipts', () => {
  it('shows persisted status and resume linkage', () => {
    const html = renderToStaticMarkup(createElement(MissionJobReceipts, {
      receipts: [{job_id: 'job-1', status: 'superseded', resumed_as: 'job-2'}, {job_id: 'job-2', status: 'awaiting_acceptance'}],
      truncated: false,
    }))
    expect(html).toContain('Substituída por outro job')
    expect(html).toContain('Retomada como')
    expect(html).toContain('job-2')
    expect(html).toContain('Aguardando aceite')
    expect(html).not.toContain('lista de recibos está incompleta')
  })

  it('distinguishes an empty response from a complete history', () => {
    const html = renderToStaticMarkup(createElement(MissionJobReceipts, {receipts: [], truncated: true}))
    expect(html).toContain('Nenhum recibo disponível nesta consulta')
    expect(html).toContain('A lista de recibos está incompleta')
    expect(html).toContain('role="status"')
  })
})
