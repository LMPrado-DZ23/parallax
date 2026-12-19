import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AgentRuntimePanel, submitRuntimeTool } from './AgentRuntimePanel'

describe('AgentRuntimePanel', () => {
  it('shows disconnected empty state and disables actions without runtime data', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, { connected: false }))
    expect(html).toContain('Desconectado')
    expect(html).toContain('Conecte um runtime para carregar ferramentas.')
    expect(html).toContain('Nenhum workspace selecionado')
    expect(html).toContain('disabled=""')
  })

  it('renders only passed workspace, schema, operation, result and error', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {
      connected: true, workspace: { path: 'C:\\work\\demo', displayName: 'Demo', projectId: 'parallax_demo' },
      tools: [{ name: 'review', description: 'Revisar arquivos', inputSchema: { type: 'object', properties: { scope: { type: 'string' } } } }],
      missions: [{ project_id: 'parallax_demo', mission_id: 'mission-1', goal: 'Revisar o projeto', loop_status: 'awaiting_acceptance', updated_at: '2026-12-19' }],
      selectedMissionId: 'mission-1', missionStatus: { mission: { state: { status: 'running' } }, job: { job_id: 'job-1', status: 'running' } },
      operation: { id: 'op-1', label: 'Revisão' }, result: { ok: true }, error: 'Falha parcial',
      onSelectWorkspace: () => {}, onCallTool: () => {}, onRefreshMissions: () => {}, onSelectMission: () => {}, onPauseMission: () => {}, onCancelMission: () => {}, onCancel: () => {},
    }))
    expect(html).toContain('Demo')
    expect(html).toContain('C:\\work\\demo')
    expect(html).toContain('review')
    expect(html).toContain('Revisão')
    expect(html).toContain('&quot;ok&quot;: true')
    expect(html).toContain('Falha parcial')
    expect(html).toContain('scope')
    expect(html).toContain('Missões deste projeto')
    expect(html).toContain('Revisar o projeto')
    expect(html).toContain('Pausar após esta etapa')
    expect(html).toContain('Cancelar missão')
    expect(html).toContain('Detalhes da missão')
    expect(html).not.toContain('invented-tool')
    expect(html).toContain('aria-describedby="runtime-schema-review runtime-error-review"')
  })

  it('rejects invalid JSON without callback and passes parsed object arguments', () => {
    const callback = vi.fn()
    expect(submitRuntimeTool('review', '{bad', callback)).toBe('JSON inválido.')
    expect(callback).not.toHaveBeenCalled()
    expect(submitRuntimeTool('review', '{"depth":2}', callback)).toBeNull()
    expect(callback).toHaveBeenCalledExactlyOnceWith('review', { depth: 2 })
  })

  it('does not offer live controls for persisted orphaned jobs', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {
      connected: true, workspace: { path: 'C:\\work\\demo', displayName: 'Demo', projectId: 'parallax_demo' },
      missions: [], selectedMissionId: 'mission-1',
      missionStatus: { job: { job_id: 'job-old', status: 'orphaned', persisted: true } },
      onSelectWorkspace: () => {}, onCallTool: () => {}, onPauseMission: () => {}, onCancelMission: () => {},
    }))
    expect(html).toContain('controles indisponíveis até reconciliação')
    expect(html).not.toContain('Pausar após esta etapa')
    expect(html).not.toContain('Cancelar missão')
  })

  it('shows local mission readiness checks and makes blocked prerequisites explicit', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {
      connected: true, workspace: {path: 'C:\\work\\demo', displayName: 'Demo', projectId: 'parallax_demo'},
      missionReadiness: {ready: false, checks: [
        {id: 'acp_executor', status: 'blocked', detail: 'ACP executor is not configured.'},
        {id: 'cost_bound', status: 'blocked', detail: 'No finite cost bound is configured.'},
      ]},
      onCheckMissionReadiness: () => {},
    }))
    expect(html).toContain('Prontidão para executar missões')
    expect(html).toContain('A verificação é local e não inicia CLIs nem chama provedores.')
    expect(html).toContain('Execução bloqueada até resolver os pré-requisitos')
    expect(html).toContain('ACP executor is not configured.')
    expect(html).toContain('No finite cost bound is configured.')
  })
})
