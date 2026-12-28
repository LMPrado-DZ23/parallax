import { useState } from 'react'
import './AgentRuntimePanel.css'
import { MissionExecutionSummary } from './MissionExecutionSummary'
import { formatConsensus } from '../lib/consensus-display'

export type RuntimeTool = { name: string; description?: string; inputSchema?: unknown }
export type RuntimeWorkspace = { path: string; displayName: string; projectId: string }
export type RuntimeMission = { project_id: string; mission_id: string; status?: string; loop_status?: string; goal?: string; next_action?: string; updated_at?: string; dag?: { nodes: number; done: number; failed: number } }
export type RuntimeMissionReadiness = { ready: boolean; projectId?: string; checks: Array<{ id: string; status: 'pass' | 'blocked'; detail: string }> }
export type RuntimeOperation = { id: string; label: string }
export type RuntimeCli = { id: string; name: string; version?: string; usable: boolean; reason?: string }
export type RuntimeCliPatchArtifact = {
  missionId: string
  authorCliId: string
  content: string
  sha256: string
  preparedHead?: string
  preparedFiles?: Array<{path:string;operation:'create'|'update'|'delete';base_sha256:string|null;proposed_sha256:string|null;proposed_chars:number}>
}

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
  cliReviewers?: RuntimeCli[]
  cliPatchArtifact?: RuntimeCliPatchArtifact | null
  error?: string | null
  onSelectWorkspace?: () => void
  onCallTool?: (name: string, args: Record<string, unknown>) => void
  onRefreshMissions?: () => void
  onSelectMission?: (missionId: string) => void
  onResumeMission?: (jobId: string) => void
  onPauseMission?: (jobId: string) => void
  onCancelMission?: (jobId: string) => void
  onCheckMissionReadiness?: () => void
  onStartCliReview?: (input: { cliId: string; goal: string; prompt: string; mode?: 'review' | 'patch' }) => void
  onReadCliPatch?: (missionId: string) => void
  onAuditCliPatch?: (artifact: RuntimeCliPatchArtifact, reviewerCliId: string) => void
  onRefreshCliReviewers?: () => void
  onCancel?: (id: string) => void
  onSaveResult?: (content: string, kind?: 'synthesis') => Promise<void>
}

export function submitRuntimeTool(name: string, text: string, callback?: AgentRuntimePanelProps['onCallTool']): string | null {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { return 'JSON inválido.' }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'Os argumentos devem ser um objeto JSON.'
  if (!callback) return 'Runtime indisponível.'
  callback(name, parsed as Record<string, unknown>)
  return null
}

export async function saveConsensus(result: unknown, save: (content: string) => Promise<void>): Promise<string> {
  try {
    await save(JSON.stringify(result, null, 2))
    return 'Síntese guardada localmente.'
  } catch (error) {
    return error instanceof Error ? error.message : 'Falha ao guardar síntese.'
  }
}

export function AgentRuntimePanel({
  connected, workspace, tools, operation, result, missions, selectedMissionId, missionStatus, missionReadiness, cliReviewers = [], cliPatchArtifact, error,
  onSelectWorkspace, onCallTool, onRefreshMissions, onSelectMission, onResumeMission, onPauseMission, onCancelMission, onCheckMissionReadiness, onStartCliReview, onReadCliPatch, onAuditCliPatch, onRefreshCliReviewers, onCancel, onSaveResult,
}: AgentRuntimePanelProps) {
  const [findingsText, setFindingsText] = useState('')
  const [findingsResult, setFindingsResult] = useState<unknown>(null)
  const [findingsError, setFindingsError] = useState('')
  const [findingsBusy, setFindingsBusy] = useState(false)
  async function analyzeFindings() {
    setFindingsError(''); setFindingsResult(null)
    let findings: unknown
    try { findings = JSON.parse(findingsText) } catch { setFindingsError('JSON inválido.'); return }
    if (!Array.isArray(findings)) { setFindingsError('Informe uma lista JSON de achados.'); return }
    if (!bridge?.providerBridge) { setFindingsError('Serviço local indisponível.'); return }
    setFindingsBusy(true)
    try {
      const response = await bridge.providerBridge.call('review_analyze', findings) as {ok?:boolean; error?:string; result?:unknown}
      if (!response.ok || !response.result) throw new Error(response.error || 'Falha ao analisar achados.')
      setFindingsResult(response.result)
    } catch (error) { setFindingsError(error instanceof Error ? error.message : 'Falha ao analisar achados.') }
    finally { setFindingsBusy(false) }
  }
  const [opinionsText, setOpinionsText] = useState('')
  const [consensusResult, setConsensusResult] = useState<unknown>(null)
  const [consensusError, setConsensusError] = useState('')
  const [consensusBusy, setConsensusBusy] = useState(false)
  const [consensusSaveStatus, setConsensusSaveStatus] = useState('')
  const [consensusSaving, setConsensusSaving] = useState(false)
  async function synthesizeOpinions() {
    setConsensusError('')
    setConsensusResult(null)
    setConsensusSaveStatus('')
    let opinions: unknown
    try { opinions = JSON.parse(opinionsText) } catch {
      setConsensusError('JSON inválido.')
      return
    }
    if (!Array.isArray(opinions)) {
      setConsensusError('Informe uma lista JSON de pareceres.')
      return
    }
    if (!bridge?.providerBridge) {
      setConsensusError('Serviço local indisponível.')
      return
    }
    setConsensusBusy(true)
    try {
      const response = await bridge.providerBridge.call('review_synthesize', opinions) as { ok?: boolean; error?: string; result?: unknown }
      if (!response.ok || response.result == null) throw new Error(response.error || 'Síntese indisponível.')
      setConsensusResult(response.result)
    } catch (error) {
      setConsensusError(error instanceof Error ? error.message : 'Falha ao sintetizar pareceres.')
    } finally {
      setConsensusBusy(false)
    }
  }
  const [argumentsText, setArgumentsText] = useState<Record<string, string>>({})
  const [saveStatus, setSaveStatus] = useState('')
  const [argumentErrors, setArgumentErrors] = useState<Record<string, string>>({})
  const [reviewCliId, setReviewCliId] = useState('')
  const [reviewGoal, setReviewGoal] = useState('Revisão independente do projeto')
  const [reviewPrompt, setReviewPrompt] = useState('')
  const [cliMissionMode, setCliMissionMode] = useState<'review' | 'patch'>('review')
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
        <div><p className="runtime-eyebrow">PARALLAX · AGENTES</p><h1 id="runtime-title">Ferramentas e auditoria</h1><p className="runtime-empty">O runtime pode ler o workspace e o Git, atualizar a memória de agentes do projeto e consultar missões. Revisões por CLI recebem o texto informado. Para execução ACP com propostas de arquivos, abra Projetos e missões e configure perfis autorizados.</p></div>
        <span className={`runtime-status ${connected ? 'is-connected' : ''}`} role="status">
          <i aria-hidden="true" />{connected ? 'Conectado' : 'Desconectado'}
        </span>
      </header>

      <div className="runtime-workspace">
        <div className="runtime-workspace-copy"><span className="runtime-label">Workspace autorizado</span>
          <strong>{workspace?.displayName || 'Indisponível'}</strong>
          <code>{workspace?.path || 'Nenhum workspace selecionado'}</code>
          <p className="runtime-empty">A autorização não permite escrita direta nos arquivos da pasta nem compartilha automaticamente credenciais OAuth, API ou CLI. Pausar, cancelar, reservar ou liberar uma missão pede confirmação.</p></div>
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
            {jobControlAvailable && jobStatus === 'paused' && onResumeMission &&
              <button type="button" className="runtime-button" disabled={Boolean(operation)} onClick={() => onResumeMission(activeJobId)}>Retomar execução</button>}
            {jobControlAvailable && onCancelMission &&
              <button type="button" className="runtime-button runtime-cancel" disabled={Boolean(operation)} onClick={() => onCancelMission(activeJobId)}>Cancelar missão</button>}
          </div>}
          <MissionExecutionSummary value={missionStatus} />
          <details><summary>Dados completos da missão</summary><pre>{missionStatus === undefined || missionStatus === null ? 'Selecione uma missão para carregar os detalhes.' : typeof missionStatus === 'string' ? missionStatus : JSON.stringify(missionStatus, null, 2)}</pre></details></div>}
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

      <section className="runtime-missions" aria-labelledby="runtime-cli-review-title">
        <div className="runtime-section-heading"><div><h2 id="runtime-cli-review-title">Revisão independente por CLI</h2>
          <p className="runtime-empty">Inicia uma missão durável de revisão. A CLI recebe somente o texto fornecido; o Parallax não entrega arquivos do workspace nem acesso de escrita.</p></div>
          <button type="button" className="runtime-button" disabled={Boolean(operation) || !onRefreshCliReviewers} onClick={onRefreshCliReviewers}>Atualizar CLIs</button></div>
        {!cliReviewers.length ? <p className="runtime-empty">Nenhuma CLI utilizável foi detectada. Instale e valide uma CLI local para habilitar missões CLI.</p> : <div className="runtime-cli-review-form">
          <label>CLI revisora<select value={reviewCliId} onChange={(event) => setReviewCliId(event.target.value)} disabled={!available || Boolean(operation)}>
            <option value="">Escolha uma CLI</option>{cliReviewers.filter((cli) => !(cliPatchArtifact && selectedMissionId === cliPatchArtifact.missionId && cli.id === cliPatchArtifact.authorCliId)).map((cli) => <option key={cli.id} value={cli.id}>{cli.name}{cli.version ? ` · ${cli.version}` : ''}</option>)}
          </select></label>
          <label>Modo<select value={cliMissionMode} onChange={(event) => setCliMissionMode(event.target.value as 'review' | 'patch')} disabled={!available || Boolean(operation)}>
            <option value="review">Auditoria independente, somente leitura</option><option value="patch">Propor alteração como diff, sem escrever no workspace</option>
          </select></label>
          <label>Objetivo da missão<input value={reviewGoal} maxLength={8000} onChange={(event) => setReviewGoal(event.target.value)} disabled={!available || Boolean(operation)} /></label>
          <label>Pedido e evidências<textarea value={reviewPrompt} maxLength={32000} rows={6} onChange={(event) => setReviewPrompt(event.target.value)} disabled={!available || Boolean(operation)} placeholder={cliMissionMode === 'review' ? 'Cole o diff, os critérios e as evidências que a CLI deve revisar.' : 'Descreva a alteração e inclua somente o contexto que pode ser enviado à CLI.'} /></label>
          <p className="runtime-empty">A execução usa a sessão local da CLI e pode consumir cota ou gerar cobrança na conta dessa CLI. O Parallax pedirá confirmação antes de enviar o texto.</p>
          <button type="button" className="runtime-button runtime-run" disabled={!available || Boolean(operation) || !onStartCliReview || !reviewCliId || !reviewGoal.trim() || !reviewPrompt.trim()}
            onClick={() => onStartCliReview?.({cliId: reviewCliId, goal: reviewGoal.trim(), prompt: reviewPrompt, mode: cliMissionMode})}>{cliMissionMode === 'review' ? 'Iniciar revisão CLI' : 'Gerar proposta de patch'}</button>
        </div>}
        {selectedMissionId?.startsWith('cli-patch-') && <button type="button" className="runtime-button" disabled={!available || Boolean(operation) || !onReadCliPatch}
          onClick={() => onReadCliPatch?.(selectedMissionId)}>Ler e preparar diff proposto</button>}
        {selectedMissionId && cliPatchArtifact?.missionId === selectedMissionId && <>
          {cliPatchArtifact.preparedFiles && <>
            <p className="runtime-empty">Prévia conferida contra o conteúdo atual. Nenhum arquivo foi alterado.</p>
            {cliPatchArtifact.preparedHead && <p className="runtime-mission-meta">HEAD base: {cliPatchArtifact.preparedHead}</p>}
            <ul className="runtime-mission-list" aria-label="Arquivos preparados para revisão, sem aplicação">
            {cliPatchArtifact.preparedFiles.map((file) => <li key={file.path}>
              <span className="runtime-mission-heading"><strong>{file.path}</strong><span className="runtime-mission-status">{file.operation === 'create' ? 'Criar' : file.operation === 'delete' ? 'Excluir' : 'Alterar'}</span></span>
              <span className="runtime-mission-meta">Base: {file.base_sha256 ?? 'arquivo ausente'} · Proposta: {file.proposed_sha256 ?? 'arquivo removido'}{file.proposed_sha256 ? ` · ${file.proposed_chars} caracteres` : ''}</span>
            </li>)}
            </ul>
          </>}
          <button type="button" className="runtime-button" disabled={!available || Boolean(operation) || !reviewCliId || reviewCliId === cliPatchArtifact.authorCliId || cliPatchArtifact.content.length > 30_000 || !onAuditCliPatch}
            onClick={() => onAuditCliPatch?.(cliPatchArtifact, reviewCliId)}>Auditar diff com outra CLI</button>
          {cliPatchArtifact.content.length > 30_000 && <p role="status">Este diff excede o limite atual de 30.000 caracteres para auditoria por CLI. A proposta permanece disponível para leitura; nenhuma auditoria parcial será enviada.</p>}
        </>}
      </section>

      <section className="runtime-missions" aria-labelledby="runtime-findings-title">
        <div className="runtime-section-heading"><div><h2 id="runtime-findings-title">Análise de achados</h2>
          <p className="runtime-empty">Normaliza e deduplica achados fornecidos em JSON. As linhas dos arquivos ficam sem verificação.</p></div></div>
        <label>Achados JSON<textarea rows={5} maxLength={32000} spellCheck={false} value={findingsText} disabled={findingsBusy}
          onChange={event => {setFindingsText(event.target.value); setFindingsResult(null); setFindingsError('')}}
          placeholder={'[{"severity":"low","file":"src/example.ts","line":1,"evidence":"Descrição"}]'} /></label>
        <button type="button" className="runtime-button" disabled={findingsBusy || !findingsText.trim()} onClick={() => void analyzeFindings()}>Analisar achados</button>
        {findingsError && <p role="alert">{findingsError}</p>}
        {findingsResult != null && <pre className="runtime-schema" role="status">{JSON.stringify(findingsResult, null, 2)}</pre>}
      </section>
      <section className="runtime-missions" aria-labelledby="runtime-consensus-title">
        <div className="runtime-section-heading"><div><h2 id="runtime-consensus-title">Síntese de pareceres</h2>
          <p className="runtime-empty">Agregue pareceres existentes em JSON. A síntese não executa revisores e não autoriza alterações. As linhas dos arquivos ficam sem verificação neste painel.</p></div></div>
        <label>Pareceres JSON<textarea rows={5} maxLength={32000} spellCheck={false} value={opinionsText} disabled={consensusBusy || consensusSaving}
          onChange={event => { setOpinionsText(event.target.value); setConsensusResult(null); setConsensusError(''); setConsensusSaveStatus('') }}
          placeholder={'[{"reviewer":"revisor-1","verdict":"approve","findings":[]}]'} /></label>
        <button type="button" className="runtime-button" disabled={consensusBusy || !opinionsText.trim()}
          onClick={() => void synthesizeOpinions()}>Sintetizar pareceres</button>
        {consensusError && <p role="alert">{consensusError}</p>}
        {consensusResult != null && <>
          {formatConsensus(consensusResult) && <pre role="status" className="runtime-schema">{formatConsensus(consensusResult)}</pre>}
          <details open={!formatConsensus(consensusResult)}><summary>Resultado JSON completo</summary>
            <pre className="runtime-schema">{JSON.stringify(consensusResult, null, 2)}</pre>
          </details>
          {onSaveResult && <button type="button" className="runtime-button" disabled={consensusSaving || consensusBusy} onClick={async () => {
            setConsensusSaving(true)
            setConsensusSaveStatus('')
            try {
              setConsensusSaveStatus(await saveConsensus(consensusResult, content => onSaveResult(content, 'synthesis')))
            } finally { setConsensusSaving(false) }
          }}>Guardar síntese localmente</button>}
          {consensusSaveStatus && <p role="status">{consensusSaveStatus}</p>}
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
              <textarea id={`runtime-args-${tool.name}`} aria-describedby={`runtime-schema-${tool.name}${argumentErrors[tool.name] ? ` runtime-error-${tool.name}` : ''}`} rows={4} maxLength={8192} spellCheck={false} value={argumentsText[tool.name] ?? '{}'} onChange={(event) => { setArgumentsText((current) => ({ ...current, [tool.name]: event.target.value })); setArgumentErrors((current) => ({ ...current, [tool.name]: '' })) }} />
              <span id={`runtime-schema-${tool.name}`} className="runtime-visually-hidden">{schemaSummary}</span>
              {argumentErrors[tool.name] && <span id={`runtime-error-${tool.name}`} className="runtime-argument-error" role="alert">{argumentErrors[tool.name]}</span>}
              {!supported && <span className="runtime-argument-error">Execução desativada: schema não suportado.</span>}
              <button type="button" className="runtime-button runtime-run" disabled={!available || Boolean(operation) || !supported} onClick={() => submitTool(tool.name)}>Executar</button>
            </div></li>
          })}</ul>}
      </div>
      <div className="runtime-result"><h2>Resultado</h2><pre>{result === undefined || result === null ? 'Nenhum resultado disponível.' : typeof result === 'string' ? result : JSON.stringify(result, null, 2)}</pre>
        {onSaveResult && result != null && <button type="button" className="runtime-button" onClick={async () => {
          setSaveStatus('')
          try {
            await onSaveResult(typeof result === 'string' ? result : JSON.stringify(result, null, 2))
            setSaveStatus('Solicitação de armazenamento concluída.')
          } catch (error) { setSaveStatus(error instanceof Error ? error.message : 'Falha ao guardar resultado.') }
        }}>Guardar resultado localmente</button>}
        {saveStatus && <p role="status">{saveStatus}</p>}
      </div>
    </section>
  )
}
import { bridge } from '../lib/platform'
