import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AgentRuntimePanel, saveConsensus, submitRuntimeTool } from './AgentRuntimePanel'

describe('saving a review synthesis', () => {
  it('passes the complete synthesis to the local storage callback', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const result = { verdict: 'review', findings: ['finding'] }
    expect(await saveConsensus(result, save)).toBe('Síntese guardada localmente.')
    expect(save).toHaveBeenCalledOnce()
    expect(JSON.parse(save.mock.calls[0][0])).toEqual(result)
  })

  it('reports storage rejection without claiming success', async () => {
    const save = vi.fn().mockRejectedValue(new Error('Ative o armazenamento de resultados nas configurações.'))
    expect(await saveConsensus({}, save)).toBe('Ative o armazenamento de resultados nas configurações.')
  })
})

describe('AgentRuntimePanel', () => {
  it('distinguishes text-only CLI reviews from ACP workspace execution', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, { connected: true }))
    expect(html).toContain('Ferramentas e auditoria')
    expect(html).toContain('Para execução ACP com propostas de arquivos')
    expect(html).not.toContain('continua bloqueada até conectar um executor isolado')
  })
  it('shows disconnected empty state and disables actions without runtime data', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, { connected: false }))
    expect(html).toContain('Desconectado')
    expect(html).toContain('Conecte um runtime para carregar ferramentas.')
    expect(html).toContain('Nenhum workspace selecionado')
    expect(html).toContain('disabled=""')
  })

  it('discloses that opinion synthesis is not an independent review and leaves file lines unchecked', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, { connected: true }))
    expect(html).toContain('Síntese de pareceres')
    expect(html).toContain('não executa revisores')
    expect(html).toContain('linhas dos arquivos ficam sem verificação')
    expect(html).toContain('Sintetizar pareceres')
    expect(html).toContain('Analisar achados')
  })

  it('discloses the project memory and workspace access scope', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, { connected: true }))
    expect(html).toContain('ler o workspace e o Git')
    expect(html).toContain('atualizar a memória de agentes do projeto')
    expect(html).toContain('não permite escrita direta nos arquivos da pasta')
    expect(html).toContain('nem compartilha automaticamente credenciais OAuth, API ou CLI')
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
    expect(html).toContain('aria-describedby="runtime-schema-review"')
    expect(html).toContain('<div class="runtime-error" role="alert">Falha parcial</div>')
  })

  it('rejects invalid JSON without callback and passes parsed object arguments', () => {
    const callback = vi.fn()
    expect(submitRuntimeTool('review', '{bad', callback)).toBe('JSON inválido.')
    expect(callback).not.toHaveBeenCalled()
    expect(submitRuntimeTool('review', '{"depth":2}', callback)).toBeNull()
    expect(callback).toHaveBeenCalledExactlyOnceWith('review', { depth: 2 })
  })

  it('offers resume only for a live paused job', () => {
    const props = {
      connected:true,workspace:{path:'C:/work',displayName:'Demo',projectId:'project-a'},
      selectedMissionId:'mission-1',missionStatus:{job:{job_id:'job-123',status:'paused'}},
      onResumeMission:()=>{},onCallTool:()=>{},
    }
    expect(renderToStaticMarkup(createElement(AgentRuntimePanel,props))).toContain('Retomar execucao'.replace('execucao','execu\u00e7\u00e3o'))
    const persisted={...props,missionStatus:{job:{job_id:'job-123',status:'paused',persisted:true}}}
    expect(renderToStaticMarkup(createElement(AgentRuntimePanel,persisted))).not.toContain('Retomar execu\u00e7\u00e3o')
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

  it('offers a local CLI review form only for scan-approved CLIs and discloses quota use', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {
      connected: true, workspace: {path:'C:\\work\\demo',displayName:'Demo',projectId:'parallax_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'},
      cliReviewers:[{id:'codex',name:'Codex CLI',version:'1.2.3',usable:true}], onStartCliReview:()=>{},
    }))
    expect(html).toContain('Revisão independente por CLI')
    expect(html).toContain('Codex CLI · 1.2.3')
    expect(html).toContain('pode consumir cota ou gerar cobrança')
    expect(html).toContain('Iniciar revisão CLI')
    expect(html).toContain('Propor alteração como diff, sem escrever no workspace')
    expect(html).toContain('Atualizar CLIs')
    expect(html).not.toContain('Claude Code ·')
  })

  it('allows local CLI discovery while disconnected but keeps mission execution disabled', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {
      connected: false,
      cliReviewers: [{ id: 'codex', name: 'Codex CLI', usable: true }],
      onRefreshCliReviewers: () => {},
      onStartCliReview: () => {},
    }))
    const refreshButton = html.match(/<button\b[^>]*>Atualizar CLIs<\/button>/)?.[0]
    const startButton = html.match(/<button\b[^>]*>Iniciar revisão CLI<\/button>/)?.[0]
    expect(refreshButton).toBeDefined()
    expect(refreshButton).not.toContain('disabled=""')
    expect(startButton).toContain('disabled=""')
  })

  it('offers to read a CLI patch artifact only for a selected CLI patch mission', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {connected:true,
      workspace:{path:'C:\\work\\demo',displayName:'Demo',projectId:'parallax_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'},
      selectedMissionId:'cli-patch-123',onReadCliPatch:()=>{}}))
    expect(html).toContain('Ler e preparar diff proposto')
  })

  it('shows prepared file hashes without claiming that the proposal was applied', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {connected:true,
      workspace:{path:'C:\\work\\demo',displayName:'Demo',projectId:'parallax_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'},
      selectedMissionId:'cli-patch-123',cliPatchArtifact:{missionId:'cli-patch-123',authorCliId:'codex',content:'diff',sha256:'a'.repeat(64),
        preparedFiles:[{path:'src/example.ts',operation:'update',base_sha256:'b'.repeat(64),proposed_sha256:'c'.repeat(64),proposed_chars:42}]}}))
    expect(html).toContain('src/example.ts')
    expect(html).toContain('Prévia conferida contra o conteúdo atual. Nenhum arquivo foi alterado.')
    expect(html).toContain('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')
  })

  it('offers patch audit with a different CLI than the recorded author', () => {
    const html = renderToStaticMarkup(createElement(AgentRuntimePanel, {connected:true,
      workspace:{path:'C:\\work\\demo',displayName:'Demo',projectId:'parallax_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'},
      selectedMissionId:'cli-patch-123',cliPatchArtifact:{missionId:'cli-patch-123',authorCliId:'codex',content:'diff --git a/x b/x',sha256:'a'.repeat(64)},
      cliReviewers:[{id:'codex',name:'Codex CLI',usable:true},{id:'claude',name:'Claude Code',usable:true}],onAuditCliPatch:()=>{}}))
    expect(html).toContain('Auditar diff com outra CLI')
    expect(html).not.toContain('<option value="codex">')
    expect(html).toContain('<option value="claude">')
  })
})
