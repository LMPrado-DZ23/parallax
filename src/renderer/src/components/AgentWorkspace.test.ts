import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AgentWorkspace, workspaceTabForKey } from './AgentWorkspace'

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
    expect(html).toContain('role="tablist"')
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*tabindex="0"/)
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*tabindex="-1"/)
    const controls = [...html.matchAll(/aria-controls="([^"]+)"/g)].map(match => match[1])
    expect(controls).toHaveLength(2)
    for (const panel of controls) expect(html).toContain(`role="tabpanel" id="${panel}"`)
    expect(html).toMatch(/role="tabpanel"[^>]*hidden=""/)
  })

  it('supports horizontal keyboard navigation with wraparound and ignores unrelated keys', () => {
    expect(workspaceTabForKey('ArrowRight', 'missions')).toBe('runtime')
    expect(workspaceTabForKey('ArrowRight', 'runtime')).toBe('missions')
    expect(workspaceTabForKey('ArrowLeft', 'missions')).toBe('runtime')
    expect(workspaceTabForKey('Home', 'runtime')).toBe('missions')
    expect(workspaceTabForKey('End', 'missions')).toBe('runtime')
    expect(workspaceTabForKey('Tab', 'missions')).toBeNull()
  })
})
