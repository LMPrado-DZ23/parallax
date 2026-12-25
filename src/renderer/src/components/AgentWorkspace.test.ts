import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AgentWorkspace } from './AgentWorkspace'

describe('AgentWorkspace', () => {
  it('opens projects and missions first and exposes the runtime section', () => {
    const html = renderToStaticMarkup(createElement(AgentWorkspace, {
      missions: createElement('p', null, 'Mission content'),
      runtime: createElement('p', null, 'Runtime content'),
    }))
    expect(html).toContain('Projetos e missões')
    expect(html).toContain('Ferramentas e auditoria')
    expect(html).toContain('Mission content')
    expect(html).not.toContain('Runtime content')
    expect(html).toContain('aria-current="page"')
  })
})
