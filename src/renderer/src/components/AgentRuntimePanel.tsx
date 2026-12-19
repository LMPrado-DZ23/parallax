import { useState } from 'react'
import './AgentRuntimePanel.css'

export type RuntimeTool = { name: string; description?: string; inputSchema?: unknown }
export type RuntimeWorkspace = { path: string; displayName: string; projectId: string }
export type RuntimeMission = { project_id: string; mission_id: string; status?: string; loop_status?: string; goal?: string; next_action?: string; updated_at?: string; dag?: { nodes: number; done: number; failed: number } }
export type RuntimeMissionReadiness = { ready: boolean; projectId?: string; checks: Array<{ id: string; status: 'pass' | 'blocked'; detail: string }> }
export type RuntimeOperation = { id: string; label: string }

export type AgentRuntimePanelProps = {
  connected: boolean
  workspace?: RuntimeWorkspace | null
  tools?: RuntimeTool[] | null
  operation?: RuntimeOperation | null
  result?: unknown
  missions?: RuntimeMission[]
  selectedMissionId?: string | null
  missionStatus?: unknown
  missionReadiness?: RuntimeMissionReadiness | null
  error?: string | null
  onSelectWorkspace?: () => void
  onCallTool?: (name: string, args: Record<string, unknown>) => void
  onRefreshMissions?: () => void
  onSelectMission?: (missionId: string) => void
  onPauseMission?: (jobId: string) => void
  onCancelMission?: (jobId: string) => void
  onCheckMissionReadiness?: () => void
  onCancel?: (id: string) => void
}

export function submitRuntimeTool(name: string, text: string, callback?: AgentRuntimePanelProps['onCallTool']): string | null {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { return 'JSON inválido.' }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'Os argumentos devem ser um objeto JSON.'
  if (!callback) return 'Runtime indisponível.'
  callback(name, parsed as Record<string, unknown>)
  return null
}

export function AgentRuntimePanel({
  connected, workspace, tools, operation, result, missions, selectedMissionId, missionStatus, missionReadiness, error,
  onSelectWorkspace, onCallTool, onRefreshMissions, onSelectMission, onPauseMission, onCancelMission, onCheckMissionReadiness, onCancel,
}: AgentRuntimePanelProps) {
  const [argumentsText, setArgumentsText] = useState<Record<string, string>>({})
  const [argumentErrors, setArgumentErrors] = useState<Record<string, string>>({})
  const available = connected && Boolean(workspace?.path) && Boolean(onCallTool)
  const missionDetails = missionStatus as { job?: { job_id?: string; status?: string; persisted?: boolean } } | undefined
  const activeJobId = missionDetails?.job?.job_id
  const jobStatus = missionDetails?.job?.status
  const jobControlAvailable = Boolean(activeJobId && !missionDetails?.job?.persisted && ['queued', 'running', 'paused'].includes(jobStatus || ''))
  const submitTool = (name: string) => {
    const validationError = submitRuntimeTool(name, argumentsText[name] ?? '{}', onCallTool)
    setArgumentErrors((current) => ({ ...current, [name]: validationError ?? '' }))
  }
  return (
    <section className="runtime-panel" aria-labelledby="runtime-title">
      <header className="runtime-header">
        <div><p className="runtime-eyebrow">PARALLAX · AGENTES</p><h1 id="runtime-title">Projeto e missões</h1><p className="runtime-empty">Estado de missão do workspace autorizado. Execução ACP indisponível até conectar um executor isolado.</p></div>
        <span className={`runtime-status ${connected ? 'is-connected' : ''}`} role="status">
          <i aria-hidden="true" />{connected ? 'Conectado' : 'Desconectado'}
        </span>
      </header>

      <div className="runtime-workspace">
        <div className="runtime-workspace-copy"><span className="runtime-label">Workspace autorizado</span>
          <strong>{workspace?.displayName || 'Indisponível'}</strong>
          <code>{workspace?.path || 'Nenhum workspace selecionado'}</code></div>
        <button type="button" className="runtime-button" disabled={!connected || !onSelectWorkspace} onClick={onSelectWorkspace}>Selecionar workspace</button>
      </div>

      {error && <div className="runtime-error" role="alert">{error}</div>}
      {operation && <div className="runtime-operation" role="status"><span><b>{operation.label}</b><small>Operação em andamento</small></span>
        {onCancel && <button type="button" className="runtime-button runtime-cancel" onClick={() => onCancel(operation.id)}>Cancelar</button>}</div>}

      <section className="runtime-missions" aria-labelledby="runtime-missions-title">
        <div className="runtime-section-heading"><div><h2 id="runtime-missions-title">Missões deste projeto</h2><p className="runtime-empty">Estado persistido no runtime selecionado.</p></div>
          <button type="button" className="runtime-button" disabled={!available || Boolean(operation) || !onRefreshMissions} onClick={onRefreshMissions}>Atualizar</button></div>
        {!workspace ? <p className="runtime-empty">Selecione um workspace para carregar as missões do projeto.</p> : !missions?.length ?
          <p className="runtime-empty">Nenhuma missão registrada neste runtime para este workspace.</p> :
          <ul className="runtime-mission-list">{missions.map((mission) => <li key={mission.mission_id}>
            <button type="button" className={`runtime-mission-card ${selectedMissionId === mission.mission_id ? 'is-selected' : ''}`} onClick={() => onSelectMission?.(mission.mission_id)} disabled={!onSelectMission}>
              <span className="runtime-mission-heading"><strong>{mission.goal || mission.mission_id}</strong><span className="runtime-mission-status">{mission.loop_status || mission.status || 'Sem estado'}</span></span>
              <span className="runtime-mission-meta">ID {mission.mission_id}{mission.updated_at ? ` · Atualizada ${mission.updated_at}` : ''}</span>
              {mission.next_action && <span className="runtime-mission-next">Próxima ação: {mission.next_action}</span>}
              {mission.dag && <span className="runtime-mission-meta">Tarefas: {mission.dag.done}/{mission.dag.nodes} concluídas · {mission.dag.failed} falhas</span>}
            </button>
          </li>)}</ul>}
        {selectedMissionId && <div className="runtime-mission-detail"><div className="runtime-section-heading"><h3>Detalhes da missão</h3><span>{selectedMissionId}</span></div>
          {activeJobId && <div className="runtime-job-controls" aria-label="Controles da execução">
            <span>Execução {jobStatus || 'sem estado'}</span>
            {missionDetails?.job?.persisted && <span>Execução persistida após reinício: controles indisponíveis até reconciliação.</span>}
            {jobControlAvailable && ['queued', 'running'].includes(jobStatus || '') && onPauseMission &&
              <button type="button" className="runtime-button" disabled={Boolean(operation)} onClick={() => onPauseMission(activeJobId)}>Pausar após esta etapa</button>}
            {jobControlAvailable && onCancelMission &&
              <button type="button" className="runtime-button runtime-cancel" disabled={Boolean(operation)} onClick={() => onCancelMission(activeJobId)}>Cancelar missão</button>}
          </div>}
          <pre>{missionStatus === undefined || missionStatus === null ? 'Selecione uma missão para carregar os detalhes.' : typeof missionStatus === 'string' ? missionStatus : JSON.stringify(missionStatus, null, 2)}</pre></div>}
      </section>

      <section className="runtime-missions" aria-labelledby="runtime-readiness-title">
        <div className="runtime-section-heading"><div><h2 id="runtime-readiness-title">Prontidão para executar missões</h2>
          <p className="runtime-empty">A verificação é local e não inicia CLIs nem chama provedores.</p></div>
          <button type="button" className="runtime-button" disabled={!workspace || Boolean(operation) || !onCheckMissionReadiness} onClick={onCheckMissionReadiness}>Verificar prontidão</button></div>
        {!missionReadiness ? <p className="runtime-empty">Verifique os pré-requisitos do executor e do orçamento.</p> : <>
          <p className="runtime-mission-status" role="status">{missionReadiness.ready ? 'Pronto para executar' : 'Execução bloqueada até resolver os pré-requisitos'}</p>
          <ul className="runtime-mission-list">{missionReadiness.checks.map((check) => <li key={check.id}>
            <span className="runtime-mission-heading"><strong>{check.id}</strong><span className="runtime-mission-status">{check.status === 'pass' ? 'Verificado' : 'Pendente'}</span></span>
            <span className="runtime-mission-meta">{check.detail}</span>
          </li>)}</ul>
        </>}
      </section>

      <div className="runtime-tools"><div className="runtime-section-heading"><h2>Ferramentas disponíveis</h2><span>{tools?.length ?? '—'}</span></div>
        {!tools?.length ? <p className="runtime-empty">{connected ? 'Nenhuma ferramenta disponível.' : 'Conecte um runtime para carregar ferramentas.'}</p> :
          <ul>{tools.map((tool) => {
            const schema = tool.inputSchema
            const supported = schema === undefined || Boolean(schema && typeof schema === 'object' && !Array.isArray(schema) && ((schema as { type?: unknown }).type === undefined || (schema as { type?: unknown }).type === 'object'))
            const schemaSummary = schema === undefined ? 'Schema de entrada indisponível.' : supported ? JSON.stringify(schema) : 'Schema não suportado pelo editor JSON.'
            return <li key={tool.name} className="runtime-tool-item"><div className="runtime-tool-content"><strong>{tool.name}</strong><p>{tool.description || 'Descrição indisponível'}</p>
              <p className="runtime-schema">{schemaSummary}</p>
              <label className="runtime-args-label" htmlFor={`runtime-args-${tool.name}`}>Argumentos JSON para {tool.name}</label>
              <textarea id={`runtime-args-${tool.name}`} aria-describedby={`runtime-schema-${tool.name} runtime-error-${tool.name}`} rows={4} maxLength={8192} spellCheck={false} value={argumentsText[tool.name] ?? '{}'} onChange={(event) => { setArgumentsText((current) => ({ ...current, [tool.name]: event.target.value })); setArgumentErrors((current) => ({ ...current, [tool.name]: '' })) }} />
              <span id={`runtime-schema-${tool.name}`} className="runtime-visually-hidden">{schemaSummary}</span>
              {argumentErrors[tool.name] && <span id={`runtime-error-${tool.name}`} className="runtime-argument-error" role="alert">{argumentErrors[tool.name]}</span>}
              {!supported && <span className="runtime-argument-error">Execução desativada: schema não suportado.</span>}
              <button type="button" className="runtime-button runtime-run" disabled={!available || Boolean(operation) || !supported} onClick={() => submitTool(tool.name)}>Executar</button>
            </div></li>
          })}</ul>}
      </div>
      <div className="runtime-result"><h2>Resultado</h2><pre>{result === undefined || result === null ? 'Nenhum resultado disponível.' : typeof result === 'string' ? result : JSON.stringify(result, null, 2)}</pre></div>
    </section>
  )
}
