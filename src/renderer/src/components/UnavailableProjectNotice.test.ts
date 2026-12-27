import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { UnavailableProjectNotice } from './UnavailableProjectNotice'

const render = (projects: Parameters<typeof UnavailableProjectNotice>[0]['projects']) =>
  renderToStaticMarkup(createElement(UnavailableProjectNotice, {projects}))

describe('UnavailableProjectNotice', () => {
  it('does not show a warning when all projects are available', () => {
    expect(render([{project_id: 'a', name: 'Available', available: true}])).toBe('')
  })
  it('explains unavailable entries even when another project remains usable', () => {
    const html = render([
      {project_id: 'a', name: 'Available', available: true},
      {project_id: 'b', name: 'Moved', available: false, reason: 'directory_missing'},
      {project_id: 'c', name: 'Replaced', available: false, reason: 'directory_changed'},
      {project_id: 'd', name: 'Invalid', available: false, reason: 'directory_invalid'},
    ])
    expect(html).not.toContain('Available')
    for (const text of ['Moved', 'Replaced', 'Invalid', 'Pasta não encontrada', 'Identidade da pasta alterada', 'Pasta inacessível', 'Adicionar pasta']) expect(html).toContain(text)
  })
})
