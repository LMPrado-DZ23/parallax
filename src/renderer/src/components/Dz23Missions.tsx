import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MISSION_TASK_TYPES, missionTaskType } from '../../../shared/mission-task-types'
import { AlertTriangle, Download, FolderPlus, RefreshCw, Search } from 'lucide-react'
import type { FormEvent } from 'react'
import type { Dz23MissionList, Dz23MissionStatus, Dz23PendingMissionStart, Dz23MissionStartReconciliation, Dz23Project, Dz23ProjectInspection, Dz23WorkspaceSearchResult, Dz23ProviderMissionTargetRequest, Dz23AcpProfileDto, Dz23AcpRoutingMetadataDto, Dz23AcpRoutingMetadataInput, Dz23MemoryErasurePreview, Dz23MemoryErasureResult } from '../../../shared/bridge'
import Dz23AcpRoutingSettings from './Dz23AcpRoutingSettings'
import { AcpSelectionReadiness } from './AcpSelectionReadiness'
import { MissionJobReceipts } from './MissionJobReceipts'
import { bridge, hasBackend } from '../lib/platform'
import { isCurrentMissionResponse } from '../lib/mission-response-scope'
import { proposalExportNotice } from '../lib/proposal-export-notice'
import { formatRecordedCost } from '../lib/mission-display'
import { resolveMissionJobReceipt, shouldPollMission } from '../lib/mission-job-state'
import { buildProviderMissionPlan } from '../lib/provider-mission-plan'
import { MISSION_PROVIDER_IDS, selectMissionProvider } from '../lib/mission-provider-selection'
import type { ProviderMissionPlanNode } from '../lib/provider-mission-plan'
import { formatProposalDiff, proposalDiff } from '../lib/proposal-diff'
import { useStore } from '../store'
import { Button } from './ui'

type Mission = {
  project_id: string
  mission_id: string
  status: string
  goal: string
  next_action: string
  updated_at?: string
  loop_status?: string
  dag?: { nodes: number; done: number; failed: number }
}

type MissionTargetForm = Dz23ProviderMissionTargetRequest
type ProviderMissionForm = {
  goal: string
  acceptance: string
  routingMode: 'manual' | 'adaptive'
  dailyLimitUsd: number
  callLimitUsd: number
  maxCalls: number
  targets: MissionTargetForm[]
  planNodes: ProviderMissionPlanNode[]
}

const DEFAULT_MISSION_FORM: ProviderMissionForm = {
  goal: '', acceptance: '', routingMode: 'manual', dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 2,
  targets: [
    {providerId: 'openai', model: '', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 0, outputPricePerMillionUsd: 0},
    {providerId: 'anthropic', model: '', baseURL: 'https://api.anthropic.com/v1', authSource: 'key', inputPricePerMillionUsd: 0, outputPricePerMillionUsd: 0},
  ],
  planNodes: [
    {id:'executor', title:'Executar tarefa', role:'worker', taskType:'code', prompt:'', targetIndex:0, dependsOn:[]},
    {id:'independent-review', title:'Auditar resultado', role:'reviewer', taskType:'review', prompt:'', targetIndex:1, dependsOn:['executor']},
  ],
}

function formTargetOptions(targets: ProviderMissionForm['targets']): Array<{index: number; label: string}> {
  return targets.map((target, index) => ({
    index,
    label: `${target.providerId} · ${target.model || 'modelo não informado'}`,
  }))
}

type StagedChange = Dz23MissionStatus['staged_proposals'][number]['changes'][number]

function StagedProposalFile({change}: {change: StagedChange}) {
  const [expanded, setExpanded] = useState(false)
  const diff = useMemo(() => expanded && change.baseContent !== undefined
    ? proposalDiff(change.baseContent, change.content) : null, [expanded, change.baseContent, change.content])

  return <details className="rounded border border-line bg-surface p-2" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer break-all text-xs font-medium text-fg">{change.path}</summary>
    <p className="mt-2 break-all font-mono text-[10px] text-muted">Base SHA-256: {change.baseSha256}<br />Proposta SHA-256: {change.stagedSha256}</p>
    {change.baseContent === undefined ? <>
      <p className="mt-2 text-xs text-muted">Esta proposta antiga não contém a versão base; exibindo somente o conteúdo proposto.</p>
      <pre tabIndex={0} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-hover p-2 text-xs text-fg">{change.content}</pre>
    </> : diff?.truncated ? <>
      <p className="mt-2 text-xs text-muted">Arquivo extenso: diff recolhido para manter a interface responsiva. O conteúdo abaixo é a proposta, ainda não aplicada.</p>
      <pre tabIndex={0} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-hover p-2 text-xs text-fg">{change.content}</pre>
    </> : diff && <>
      <p className="mt-2 text-xs text-muted" aria-live="polite">{diff.added} linhas adicionadas · {diff.removed} removidas · conteúdo ainda não aplicado</p>
      <pre role="region" tabIndex={0} aria-label={`Diferenças de ${change.path}: ${diff.added} linhas adicionadas e ${diff.removed} removidas`}
        className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-hover p-2 text-xs text-fg">{formatProposalDiff(diff)}</pre>
    </>}
  </details>
}

function isMission(value: unknown): value is Mission {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.project_id === 'string' && typeof item.mission_id === 'string' &&
    typeof item.status === 'string' && typeof item.goal === 'string' && typeof item.next_action === 'string'
}

function dateLabel(value: string | undefined): string {
  if (!value) return 'Data não informada'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Data inválida' : date.toLocaleString()
}

function missionJobStatusLabel(status: string): string {
  const labels: Record<string,string> = {
    completed: 'concluída', awaiting_acceptance: 'aguardando aceite', failed: 'falhou', failed_safe: 'falhou com encerramento seguro',
    cancelled: 'cancelada', deadline_exceeded: 'prazo excedido', superseded: 'substituída por outro job', resumed: 'retomada em outro job',
  }
  return labels[status] ?? `estado ${status}`
}

export function Dz23Missions() {
  const configuredProviders = useStore((state) => state.providers)
  const [result, setResult] = useState<Dz23MissionList | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [projects, setProjects] = useState<Dz23Project[]>([])
  const [projectInspection, setProjectInspection] = useState<Dz23ProjectInspection | null>(null)
  const [inspectionLoading, setInspectionLoading] = useState(false)
  const [inspectionError, setInspectionError] = useState<string | null>(null)
  const [projectsLoading, setProjectsLoading] = useState(false)
  const [projectPicking, setProjectPicking] = useState(false)
  const [memoryErasurePreview, setMemoryErasurePreview] = useState<Dz23MemoryErasurePreview | null>(null)
  const [memoryErasureResult, setMemoryErasureResult] = useState<Dz23MemoryErasureResult | null>(null)
  const [memoryErasureLoading, setMemoryErasureLoading] = useState(false)
  const [memoryErasureError, setMemoryErasureError] = useState<string | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const selectedProject = projects.find((project) => project.project_id === selectedProjectId)
  const [expandedMissionId, setExpandedMissionId] = useState<string | null>(null)
  const [missionStatus, setMissionStatus] = useState<Dz23MissionStatus | null>(null)
  const [canResumeExpandedAcp, setCanResumeExpandedAcp] = useState(false)
  const [statusLoading, setStatusLoading] = useState(false)
  const [discardingProposals, setDiscardingProposals] = useState(false)
  const [exportingProposals, setExportingProposals] = useState(false)
  const [exportingHandoff, setExportingHandoff] = useState(false)
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null)
  const [exportingContext, setExportingContext] = useState(false)
  const [contextNotice, setContextNotice] = useState<string | null>(null)
  const [inspectingContext, setInspectingContext] = useState(false)
  const [inspectionNotice, setInspectionNotice] = useState<string | null>(null)
  const inspectContext = useCallback(async () => {
    if (!bridge?.dz23Missions) return
    setInspectingContext(true)
    setInspectionNotice(null)
    try {
      const result = await bridge.dz23Missions.inspectPortableContext()
      setInspectionNotice(result.status === 'cancelled' ? 'Verificação cancelada.' :
        `Contexto verificado · ${result.schema} · ${result.files} arquivo(s) · SHA-256 ${result.sha256}${result.diff_truncated ? ' · diff truncado' : ''}. Nenhuma alteração aplicada.`)
    } catch (cause) {
      setInspectionNotice(cause instanceof Error ? cause.message : 'Não foi possível verificar o contexto.')
    } finally { setInspectingContext(false) }
  }, [])
  const [proposalNotice, setProposalNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingStarts, setPendingStarts] = useState<Dz23PendingMissionStart[]>([])
  const [reconcilingMissionId, setReconcilingMissionId] = useState<string | null>(null)
  const [reconciliation, setReconciliation] = useState<Dz23MissionStartReconciliation | null>(null)
  const [workspaceQuery, setWorkspaceQuery] = useState('')
  const [workspaceRegex, setWorkspaceRegex] = useState(false)
  const [workspaceSearch, setWorkspaceSearch] = useState<Dz23WorkspaceSearchResult | null>(null)
  const [workspaceSearchLoading, setWorkspaceSearchLoading] = useState(false)
  const [workspaceSearchError, setWorkspaceSearchError] = useState<string | null>(null)
  const [missionForm, setMissionForm] = useState<ProviderMissionForm>(DEFAULT_MISSION_FORM)
  const [acpProfiles, setAcpProfiles] = useState<Dz23AcpProfileDto[]>([])
  const [acpRoutingMetadata, setAcpRoutingMetadata] = useState<Dz23AcpRoutingMetadataDto[]>([])
  const [acpProfilesError, setAcpProfilesError] = useState<string | null>(null)
  const [acpProfileBusy, setAcpProfileBusy] = useState(false)
  const [acpProfileNotice, setAcpProfileNotice] = useState<string | null>(null)
  const [acpMissionForm, setAcpMissionForm] = useState({goal:'',acceptance:'',taskType:'code' as Exclude<typeof MISSION_TASK_TYPES[number],'review'>,routingMode:'manual' as 'manual'|'adaptive',candidateProfileIds:[] as string[],executorProfileId:'',reviewerProfileId:''})
  const missionStartRef = useRef<HTMLElement | null>(null)
  const missionGoalRef = useRef<HTMLTextAreaElement | null>(null)
  const [missionStarting, setMissionStarting] = useState(false)
  const [startedMission, setStartedMission] = useState<{projectId: string; missionId: string; jobId: string; status: string; mode:'provider'|'acp'|'unknown'} | null>(null)
  const [missionFormError, setMissionFormError] = useState<string | null>(null)
  const [missionFormNotice, setMissionFormNotice] = useState<string | null>(null)
  const [acpMissionError, setAcpMissionError] = useState<string | null>(null)
  const [acpMissionNotice, setAcpMissionNotice] = useState<string | null>(null)
  const workspaceSearchVersion = useRef(0)
  const requestVersion = useRef(0)
  const statusRequestVersion = useRef(0)
  const selectedProjectRef = useRef(selectedProjectId)

  const selectProject = useCallback((projectId: string) => {
    requestVersion.current += 1
    statusRequestVersion.current += 1
    workspaceSearchVersion.current += 1
    selectedProjectRef.current = projectId
    setResult(null)
    setMemoryErasurePreview(null)
    setMemoryErasureResult(null)
    setMemoryErasureError(null)
    setExpandedMissionId(null)
    setMissionStatus(null)
    setCanResumeExpandedAcp(false)
    setProposalNotice(null)
    setHandoffNotice(null)
    setContextNotice(null)
    setWorkspaceSearch(null)
    setWorkspaceSearchError(null)
    setWorkspaceSearchLoading(false)
    setLoading(false)
    setLoadingMore(false)
    setStatusLoading(false)
    setSelectedProjectId(projectId)
  }, [])

  const previewMemoryErasure = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject?.available) return
    setMemoryErasureLoading(true)
    setMemoryErasurePreview(null)
    setMemoryErasureResult(null)
    setMemoryErasureError(null)
    try {
      const preview = await bridge.dz23Missions.previewMemoryErasure(selectedProject.project_id)
      if (selectedProjectRef.current !== selectedProject.project_id || preview.scope !== 'project') return
      setMemoryErasurePreview(preview)
    } catch (cause) {
      setMemoryErasureError(cause instanceof Error ? cause.message : 'Não foi possível inspecionar a memória do projeto.')
    } finally { setMemoryErasureLoading(false) }
  }, [selectedProject])

  const loadProjects = useCallback(async () => {
    if (!bridge?.dz23Projects) {
      setError('A seleção de projetos está disponível no aplicativo desktop.')
      return
    }
    setProjectsLoading(true)
    setError(null)
    try {
      const available = await bridge.dz23Projects.list()
      setProjects(available)
      const nextProjectId = available.some((project) => project.project_id === selectedProjectRef.current && project.available)
        ? selectedProjectRef.current
        : available.find((project) => project.available)?.project_id ?? ''
      if (nextProjectId !== selectedProjectRef.current) selectProject(nextProjectId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os projetos autorizados.')
    } finally {
      setProjectsLoading(false)
    }
  }, [selectProject])

  const refresh = useCallback(async (projectId = selectedProjectId) => {
    if (!bridge?.dz23Missions) {
      setError('A lista de missões está disponível no aplicativo desktop.')
      return
    }
    if (!projectId) {
      setResult(null)
      return
    }
    const request = ++requestVersion.current
    setLoading(true)
    setError(null)
    try {
      const response = await bridge.dz23Missions.list(projectId, 100)
      if (!Array.isArray(response.missions) || !Number.isSafeInteger(response.total) || response.total < 0) {
        throw new Error('O serviço de missões retornou uma resposta inválida.')
      }
      if (request === requestVersion.current && selectedProjectRef.current === projectId) setResult(response)
    } catch (cause) {
      if (request === requestVersion.current && selectedProjectRef.current === projectId) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as missões.')
    } finally {
      if (request === requestVersion.current && selectedProjectRef.current === projectId) setLoading(false)
    }
  }, [selectedProjectId])

  const confirmMemoryErasure = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject?.available || !memoryErasurePreview || memoryErasurePreview.blocked) return
    setMemoryErasureLoading(true)
    setMemoryErasureError(null)
    try {
      const outcome = await bridge.dz23Missions.confirmMemoryErasure(selectedProject.project_id)
      if (selectedProjectRef.current !== selectedProject.project_id) return
      setMemoryErasureResult(outcome)
      setMemoryErasurePreview(null)
      if (outcome.status === 'erased') await refresh(selectedProject.project_id)
      if (outcome.status === 'blocked') setMemoryErasureError('O runtime detectou atividade depois da prévia. Cancele jobs e libere leases manualmente; depois gere uma nova prévia.')
    } catch (cause) {
      setMemoryErasureError(cause instanceof Error ? cause.message : 'O apagamento não foi confirmado. Verifique o estado antes de tentar de novo.')
    } finally { setMemoryErasureLoading(false) }
  }, [memoryErasurePreview, refresh, selectedProject])

  const loadMore = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProjectId || !result?.next_cursor) return
    const request = ++requestVersion.current
    setLoadingMore(true)
    setError(null)
    try {
      const response = await bridge.dz23Missions.list(selectedProjectId, 100, result.next_cursor)
      if (!Array.isArray(response.missions) || !Number.isSafeInteger(response.total) || response.total < 0) {
        throw new Error('O serviço de missões retornou uma resposta inválida.')
      }
      if (request === requestVersion.current) setResult((previous) => previous ? { ...response, missions: [...previous.missions, ...response.missions] } : response)
    } catch (cause) {
      if (request === requestVersion.current) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar mais missões.')
    } finally {
      if (request === requestVersion.current) setLoadingMore(false)
    }
  }, [result?.next_cursor, selectedProjectId])

  const toggleMissionStatus = useCallback(async (missionId: string) => {
    if (expandedMissionId === missionId) {
      statusRequestVersion.current += 1
      setStatusLoading(false)
      setExpandedMissionId(null)
      setMissionStatus(null)
      setCanResumeExpandedAcp(false)
      setHandoffNotice(null)
      return
    }
    if (!bridge?.dz23Missions || !selectedProjectId) return
    setExpandedMissionId(missionId)
    setMissionStatus(null)
    setCanResumeExpandedAcp(false)
    setProposalNotice(null)
    setHandoffNotice(null)
    setStatusLoading(true)
    setError(null)
    const request = ++statusRequestVersion.current
    try {
      const status = await bridge.dz23Missions.status(selectedProjectId, missionId)
      if (status.project_id !== selectedProjectId || status.mission_id !== missionId) throw new Error('O serviço de missões retornou detalhes de outra missão.')
      const canResumeAcp = await bridge.dz23Missions.canResumeAcp(selectedProjectId, missionId).catch(() => false)
      if (request === statusRequestVersion.current) {
        setMissionStatus(status)
        setCanResumeExpandedAcp(canResumeAcp)
        setStartedMission((current) => {
          if (!current || current.projectId !== selectedProjectId || current.missionId !== missionId) return current
          const resolved = resolveMissionJobReceipt(current.jobId,current.status,status.job_receipts)
          return resolved ? {...current,jobId:resolved.jobId,status:resolved.status} : current
        })
      }
    } catch (cause) {
      if (request === statusRequestVersion.current) {
        setExpandedMissionId(null)
        setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os detalhes da missão.')
      }
    } finally {
      if (request === statusRequestVersion.current) setStatusLoading(false)
    }
  }, [expandedMissionId, selectedProjectId])

  const discardStagedProposals = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProjectId || !missionStatus?.can_discard_staged_proposals
        || !missionStatus.staged_proposals.length) return
    const fileCount = missionStatus.staged_proposals.reduce((count, proposal) => count + proposal.changes.length, 0)
    const confirmed = window.confirm(`Descartar ${fileCount} proposta(s) de arquivo desta missão? O conteúdo staged será removido da memória do Parallax. Nenhum arquivo do projeto será alterado.`)
    if (!confirmed) return
    const request = statusRequestVersion.current
    const projectId = selectedProjectId
    setDiscardingProposals(true)
    setProposalNotice(null)
    setError(null)
    try {
      const receipt = await bridge.dz23Missions.discardProposals(selectedProjectId, missionStatus.mission_id, missionStatus.proposal_digest)
      if (!receipt.discarded || receipt.proposal_digest !== missionStatus.proposal_digest) throw new Error('O runtime não confirmou o descarte esperado.')
      if (!isCurrentMissionResponse(request, statusRequestVersion.current, projectId, selectedProjectRef.current)) return
      const refreshed = await bridge.dz23Missions.status(projectId, missionStatus.mission_id)
      if (!isCurrentMissionResponse(request, statusRequestVersion.current, projectId, selectedProjectRef.current)) return
      if (refreshed.project_id !== projectId || refreshed.mission_id !== missionStatus.mission_id) throw new Error('O estado retornado não corresponde à missão descartada.')
      setMissionStatus(refreshed)
      setProposalNotice(receipt.runtime_cleanup_confirmed
        ? `${receipt.files.length} proposta(s) descartada(s); arquivos do projeto não foram alterados.`
        : 'As propostas foram descartadas; a limpeza do processo local ainda não foi confirmada.')
    } catch (cause) {
      if (isCurrentMissionResponse(request, statusRequestVersion.current, projectId, selectedProjectRef.current)) setError(cause instanceof Error ? cause.message : 'Não foi possível descartar as propostas.')
    } finally {
      setDiscardingProposals(false)
    }
  }, [missionStatus, selectedProjectId])

  const exportStagedProposals = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProjectId || !missionStatus?.can_discard_staged_proposals
        || !missionStatus.staged_proposals.length) return
    const request = statusRequestVersion.current
    const projectId = selectedProjectId
    setExportingProposals(true)
    setProposalNotice(null)
    setError(null)
    try {
      const result = await bridge.dz23Missions.exportProposals(selectedProjectId, missionStatus.mission_id, missionStatus.proposal_digest)
      if (isCurrentMissionResponse(request, statusRequestVersion.current, projectId, selectedProjectRef.current)) setProposalNotice(proposalExportNotice(result))
    } catch (cause) {
      if (isCurrentMissionResponse(request, statusRequestVersion.current, projectId, selectedProjectRef.current)) setError(cause instanceof Error ? cause.message : 'Não foi possível exportar as propostas.')
    } finally {
      setExportingProposals(false)
    }
  }, [missionStatus, selectedProjectId])

  const exportMissionHandoff = useCallback(async (missionId: string) => {
    if (!bridge?.dz23Missions || !selectedProject?.available) return
    const projectId = selectedProject.project_id
    setExportingHandoff(true)
    setHandoffNotice(null)
    setError(null)
    try {
      const result = await bridge.dz23Missions.exportHandoff(projectId, missionId)
      if (selectedProjectRef.current !== projectId || expandedMissionId !== missionId) return
      if (result.status === 'saved') setHandoffNotice(`Handoff da missão salvo em ${result.path}. Nenhuma chamada de provedor foi feita.`)
      else setHandoffNotice('Exportação cancelada; nenhum arquivo foi salvo.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível exportar o handoff da missão.')
    } finally { setExportingHandoff(false) }
  }, [expandedMissionId, selectedProject])

  const exportPortableContext = useCallback(async (missionId: string) => {
    if (!bridge?.dz23Missions || !selectedProject?.available) return
    const projectId = selectedProject.project_id
    setExportingContext(true)
    setContextNotice(null)
    try {
      const result = await bridge.dz23Missions.exportPortableContext(projectId, missionId, 'v2')
      if (selectedProjectRef.current !== projectId || expandedMissionId !== missionId) return
      setContextNotice(result.status === 'saved'
        ? `${result.schema === 'ai_bridge.handoff/v2' ? result.handoff_mode : 'V1 legado sem marcador de modo'} · ${result.schema}: pacote salvo em ${result.path} · ${result.files} arquivo(s) · SHA-256 ${result.sha256}${result.diff_truncated ? ' · diff truncado' : ''}. Nenhuma sessão ou transcrição nativa foi transferida; nenhum agente recebeu o pacote.`
        : 'Exportação cancelada; nenhum arquivo foi salvo.')
    } catch (cause) {
      if (selectedProjectRef.current !== projectId || expandedMissionId !== missionId) return
      setContextNotice(cause instanceof Error ? cause.message : 'Não foi possível exportar o pacote de contexto.')
    } finally { setExportingContext(false) }
  }, [expandedMissionId, selectedProject])

  const addProject = useCallback(async () => {
    if (!bridge?.dz23Projects) return
    setProjectPicking(true)
    setError(null)
    try {
      const project = await bridge.dz23Projects.pick()
      if (!project) return
      setProjects((current) => [...current.filter((entry) => entry.project_id !== project.project_id), project])
      selectProject(project.project_id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível autorizar essa pasta.')
    } finally {
      setProjectPicking(false)
    }
  }, [selectProject])

  useEffect(() => { void loadProjects() }, [loadProjects])
  const refreshAcpProfiles = useCallback(async () => {
    if (!bridge?.dz23AcpProfiles) return
    const [profiles, routingMetadata] = await Promise.all([bridge.dz23AcpProfiles.list(), bridge.dz23AcpProfiles.routingMetadata()])
    setAcpProfiles(profiles)
    setAcpRoutingMetadata(routingMetadata.filter(item => profiles.some(profile => profile.id === item.profileId)))
    setAcpMissionForm(form => ({...form,
      executorProfileId: profiles.some(profile => profile.id === form.executorProfileId) ? form.executorProfileId : profiles[0]?.id ?? '',
      reviewerProfileId: profiles.some(profile => profile.id === form.reviewerProfileId) ? form.reviewerProfileId : profiles.find(profile => profile.id !== profiles[0]?.id)?.id ?? '',
      candidateProfileIds: form.candidateProfileIds.filter(id => profiles.some(profile => profile.id === id)),
    }))
    setAcpProfilesError(null)
  }, [])
  useEffect(() => {
    let current = true
    void refreshAcpProfiles().catch(cause => { if (current) setAcpProfilesError(cause instanceof Error ? cause.message : 'Não foi possível carregar os perfis ACP.') })
    return () => { current = false }
  }, [refreshAcpProfiles])
  const importAcpProfile = useCallback(async () => {
    if (!bridge?.dz23AcpProfiles) return
    setAcpProfileBusy(true)
    setAcpProfilesError(null)
    setAcpProfileNotice(null)
    try {
      const result = await bridge.dz23AcpProfiles.importProfile()
      if (result.cancelled) return
      await refreshAcpProfiles()
      setAcpProfileNotice(`Perfil ACP verificado e cadastrado: ${result.profile.version} · ${result.profile.image}`)
    } catch (cause) {
      setAcpProfilesError(cause instanceof Error ? cause.message : 'Não foi possível verificar e cadastrar o perfil ACP.')
    } finally { setAcpProfileBusy(false) }
  }, [refreshAcpProfiles])
  const removeAcpProfile = useCallback(async (profile: Dz23AcpProfileDto) => {
    if (!bridge?.dz23AcpProfiles) return
    setAcpProfileBusy(true)
    setAcpProfilesError(null)
    setAcpProfileNotice(null)
    try {
      const removed = await bridge.dz23AcpProfiles.remove(profile.id)
      if (!removed) return
      await refreshAcpProfiles()
      setAcpProfileNotice(`Perfil ACP removido: ${profile.version} · ${profile.image}`)
    } catch (cause) {
      setAcpProfilesError(cause instanceof Error ? cause.message : 'Não foi possível remover o perfil ACP.')
    } finally { setAcpProfileBusy(false) }
  }, [refreshAcpProfiles])
  const saveAcpRoutingMetadata = useCallback(async (input: Dz23AcpRoutingMetadataInput) => {
    if (!bridge?.dz23AcpProfiles) throw new Error('Integração ACP indisponível.')
    const result = await bridge.dz23AcpProfiles.setRoutingMetadata(input)
    if (!('cancelled' in result && result.cancelled)) await refreshAcpProfiles()
    return result
  }, [refreshAcpProfiles])
  const removeAcpRoutingMetadata = useCallback(async (profileId: string) => {
    if (!bridge?.dz23AcpProfiles) throw new Error('Integração ACP indisponível.')
    const removed = await bridge.dz23AcpProfiles.removeRoutingMetadata(profileId)
    if (removed) await refreshAcpProfiles()
    return removed
  }, [refreshAcpProfiles])
  useEffect(() => {
    let current = true
    setProjectInspection(null)
    setInspectionError(null)
    if (!selectedProjectId || !bridge?.dz23Projects) {
      setInspectionLoading(false)
      return () => { current = false }
    }
    setInspectionLoading(true)
    void bridge.dz23Projects.inspect(selectedProjectId).then((inspection) => {
      if (current && inspection.project_id === selectedProjectId) setProjectInspection(inspection)
    }).catch((cause: unknown) => {
      if (current) setInspectionError(cause instanceof Error ? cause.message : 'Não foi possível inspecionar o projeto local.')
    }).finally(() => {
      if (current) setInspectionLoading(false)
    })
    return () => { current = false }
  }, [selectedProjectId])
  useEffect(() => {
    setResult(null)
    setExpandedMissionId(null)
    setMissionStatus(null)
    setStatusLoading(false)
    statusRequestVersion.current += 1
    if (selectedProjectId) void refresh(selectedProjectId)
  }, [refresh, selectedProjectId])
  useEffect(() => {
    let current = true
    setPendingStarts([])
    setReconciliation(null)
    if (!selectedProjectId || !bridge?.dz23Missions) return () => { current = false }
    void bridge.dz23Missions.pendingStarts(selectedProjectId).then((items) => {
      if (current) setPendingStarts(items)
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'Não foi possível consultar inícios pendentes.')
    })
    return () => { current = false }
  }, [selectedProjectId])

  const reconcileStart = useCallback(async (missionId: string) => {
    if (!bridge?.dz23Missions || !selectedProjectId) return
    setReconcilingMissionId(missionId)
    setReconciliation(null)
    try {
      const result = await bridge.dz23Missions.reconcileStart(selectedProjectId, missionId)
      if (result.missionId !== missionId) throw new Error('A reconciliação retornou outra missão.')
      setReconciliation(result)
      if (result.cancellable && result.outcome === 'admitted' && result.jobs.length === 1) {
        setStartedMission({projectId:selectedProjectId,missionId, jobId: result.jobs[0].job_id, status: result.jobs[0].status, mode:'unknown'})
        setMissionFormNotice(`Início confirmado após reconciliação: ${result.jobs[0].job_id} (${result.jobs[0].status}). O cancelamento fica disponível enquanto a sessão local estiver ativa.`)
      } else if (result.outcome === 'admitted' && result.jobs.length === 1) {
        setMissionFormNotice(`Início confirmado: ${result.jobs[0].job_id} (${result.jobs[0].status}). Esta sessão não mantém o gateway local para controlar ou cancelar a missão.`)
      }
      setPendingStarts(await bridge.dz23Missions.pendingStarts(selectedProjectId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível reconciliar o início da missão.')
    } finally { setReconcilingMissionId(null) }
  }, [selectedProjectId])

  const searchWorkspace = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!bridge?.dz23Projects || !selectedProjectId || !selectedProject?.available || !workspaceQuery.trim()) return
    const request = ++workspaceSearchVersion.current
    setWorkspaceSearch(null)
    setWorkspaceSearchError(null)
    setWorkspaceSearchLoading(true)
    try {
      const response = await bridge.dz23Projects.search(selectedProjectId, workspaceQuery, workspaceRegex, 50)
      if (response.project_id !== selectedProjectId || response.query !== workspaceQuery || !Array.isArray(response.results)) {
        throw new Error('A pesquisa retornou dados fora do projeto selecionado.')
      }
      if (request === workspaceSearchVersion.current && selectedProjectRef.current === selectedProjectId) setWorkspaceSearch(response)
    } catch (cause) {
      if (request === workspaceSearchVersion.current && selectedProjectRef.current === selectedProjectId) {
        setWorkspaceSearchError(cause instanceof Error ? cause.message : 'Não foi possível pesquisar neste projeto.')
      }
    } finally {
      if (request === workspaceSearchVersion.current && selectedProjectRef.current === selectedProjectId) setWorkspaceSearchLoading(false)
    }
  }, [selectedProject, selectedProjectId, workspaceQuery, workspaceRegex])

  const startProviderMission = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMissionFormError(null)
    setMissionFormNotice(null)
    if (!bridge?.dz23Missions || !selectedProject?.available) return
    if (missionForm.maxCalls < missionForm.planNodes.length) {
      setMissionFormError(`O limite precisa permitir ao menos ${missionForm.planNodes.length} chamadas: uma por etapa delegada.`)
      return
    }
    let planNodes
    try {
      planNodes = buildProviderMissionPlan({
        nodes: missionForm.planNodes,
        targets: missionForm.targets,
        routingMode: missionForm.routingMode,
        goal: missionForm.goal,
        acceptance: missionForm.acceptance,
      })
    } catch (cause) {
      setMissionFormError(cause instanceof Error ? cause.message : 'O plano de missão é inválido.')
      return
    }
    if (missionForm.targets.some((target) => target.inputPricePerMillionUsd <= 0 || target.outputPricePerMillionUsd <= 0)) {
      setMissionFormError('Informe tarifas positivas atuais para entrada e saída de cada modelo. O Parallax usa esses valores apenas na estimativa contábil local.')
      return
    }
    if (missionForm.routingMode === 'adaptive') {
      const uncovered = missionForm.planNodes.filter(node => !missionForm.targets.some(target =>
        target.complexityByTaskType?.[missionTaskType(node.role, node.taskType)]?.length))
      const reviewCandidates = missionForm.targets.filter(target => target.complexityByTaskType?.review?.length)
      if (uncovered.length || reviewCandidates.length < 2) {
        setMissionFormError('Declare candidatos para cada tipo de tarefa e dois destinos distintos para revisão independente.')
        return
      }
    }
    setMissionStarting(true)
    try {
      const result = await bridge.dz23Missions.startProvider({
        project_id: selectedProject.project_id,
        goal: missionForm.goal.trim(),
        acceptance_criteria: missionForm.acceptance.trim() ? [missionForm.acceptance.trim()] : [],
        targets: missionForm.targets.map(target => ({...target, model: target.model.trim()})),
        dailyLimitUsd: missionForm.dailyLimitUsd,
        callLimitUsd: missionForm.callLimitUsd,
        maxCalls: missionForm.maxCalls,
        routingMode: missionForm.routingMode,
        plan: {nodes: planNodes},
      })
      if (result.status === 'cancelled') {
        setMissionFormNotice('Missão cancelada no diálogo de consentimento; nenhum job foi iniciado.')
        return
      }
      setStartedMission({projectId:selectedProject.project_id,missionId: result.mission_id, jobId: result.job_id, status: result.job_status, mode:'provider'})
      setMissionFormNotice(`Missão ${result.mission_id} iniciada (${result.job_status}). Nenhuma chamada foi realizada pela interface antes do seu consentimento.`)
      await refresh(selectedProject.project_id)
    } catch (cause) {
      setMissionFormError(cause instanceof Error ? cause.message : 'Não foi possível iniciar a missão.')
    } finally { setMissionStarting(false) }
  }, [missionForm, refresh, selectedProject])

  const startAcpMission = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAcpMissionError(null)
    setAcpMissionNotice(null)
    if (!bridge?.dz23Missions || !selectedProject?.available) return
    if (acpMissionForm.routingMode === 'manual' && (!acpMissionForm.executorProfileId || !acpMissionForm.reviewerProfileId || acpMissionForm.executorProfileId === acpMissionForm.reviewerProfileId)) {
      setAcpMissionError('Escolha dois perfis ACP cadastrados e distintos para executor e revisor.')
      return
    }
    if (acpMissionForm.routingMode === 'adaptive' && acpMissionForm.candidateProfileIds.length < 2) {
      setAcpMissionError('Selecione pelo menos dois candidatos ACP com metadados de roteamento configurados.')
      return
    }
    setMissionStarting(true)
    try {
      const response = await bridge.dz23Missions.startAcp({
        project_id:selectedProject.project_id,
        goal:acpMissionForm.goal.trim(),
        task_type:acpMissionForm.taskType,
        acceptance_criteria:acpMissionForm.acceptance.trim() ? [acpMissionForm.acceptance.trim()] : [],
        routing_mode:acpMissionForm.routingMode,
        ...(acpMissionForm.routingMode === 'adaptive'
          ? {candidate_profile_ids:acpMissionForm.candidateProfileIds}
          : {executor_profile_id:acpMissionForm.executorProfileId,reviewer_profile_id:acpMissionForm.reviewerProfileId}),
      })
      if (response.status === 'cancelled') {
        setAcpMissionNotice('Missão ACP cancelada no diálogo nativo; nenhum job foi iniciado.')
        return
      }
      setStartedMission({projectId:selectedProject.project_id,missionId:response.mission_id,jobId:response.job_id,status:response.job_status,mode:'acp'})
      setAcpMissionNotice(`Missão ACP ${response.mission_id} iniciada (${response.job_status}). As propostas permanecem em staging até você revisá-las.`)
      await refresh(selectedProject.project_id)
    } catch (cause) {
      setAcpMissionError(cause instanceof Error ? cause.message : 'Não foi possível iniciar a missão ACP.')
    } finally { setMissionStarting(false) }
  }, [acpMissionForm, refresh, selectedProject])

  const cancelProviderMission = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject || !startedMission || startedMission.projectId !== selectedProject.project_id) return
    const isAcp = startedMission.mode === 'acp'
    if (isAcp) setAcpMissionError(null)
    else setMissionFormError(null)
    setMissionStarting(true)
    try {
      const result = await bridge.dz23Missions.cancel(selectedProject.project_id, startedMission.missionId)
      if (selectedProjectRef.current !== startedMission.projectId) return
      const status = String(result.status ?? 'estado registrado')
      const terminal = ['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'superseded'].includes(status)
      if (terminal) setStartedMission(null)
      const notice = terminal ? `Missão encerrada: ${status}.` : `Cancelamento ainda não confirmado (${status}); você pode consultar e tentar novamente.`
      if (isAcp) setAcpMissionNotice(notice)
      else setMissionFormNotice(notice)
      await refresh(selectedProject.project_id)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Não foi possível cancelar a missão.'
      if (isAcp) setAcpMissionError(message)
      else setMissionFormError(message)
    } finally { setMissionStarting(false) }
  }, [refresh, selectedProject, startedMission])

  const pauseCurrentMission = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject || !startedMission || startedMission.projectId !== selectedProject.project_id || !['provider','acp'].includes(startedMission.mode)) return
    const isAcp = startedMission.mode === 'acp'
    if (isAcp) setAcpMissionError(null)
    else setMissionFormError(null)
    setMissionStarting(true)
    try {
      const result = await bridge.dz23Missions.pause(selectedProject.project_id,startedMission.missionId)
      if (selectedProjectRef.current !== startedMission.projectId) return
      if (result.project_id !== selectedProject.project_id || result.mission_id !== startedMission.missionId) throw new Error('A pausa retornou uma missão fora do projeto selecionado.')
      const requested = result.pause_requested === true
      setStartedMission((current) => current?.projectId === startedMission.projectId && current.missionId === startedMission.missionId
        ? {...current,status:requested?'pausing':String(result.status ?? current.status)} : current)
      const notice = requested
        ? 'Pausa solicitada. O runtime interromperá a missão ao concluir a iteração atual; consulte os detalhes até o estado ficar pausado.'
        : `A missão não está em execução pausável (${String(result.status ?? 'estado indisponível')}).`
      if (isAcp) setAcpMissionNotice(notice)
      else setMissionFormNotice(notice)
      await refresh(selectedProject.project_id)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Não foi possível pausar a missão.'
      if (isAcp) setAcpMissionError(message)
      else setMissionFormError(message)
    } finally { setMissionStarting(false) }
  }, [refresh, selectedProject, startedMission])

  const resumeCurrentMission = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject || !startedMission || startedMission.projectId !== selectedProject.project_id || startedMission.status !== 'paused'
        || !['provider','acp'].includes(startedMission.mode)) return
    const isAcp = startedMission.mode === 'acp'
    if (isAcp) setAcpMissionError(null)
    else setMissionFormError(null)
    setMissionStarting(true)
    try {
      const result = await bridge.dz23Missions.resume(selectedProject.project_id,startedMission.missionId)
      if (selectedProjectRef.current !== startedMission.projectId) return
      if (result.status === 'cancelled') {
        const notice = 'A missão permaneceu pausada; a retomada foi cancelada no diálogo nativo.'
        if (isAcp) setAcpMissionNotice(notice)
        else setMissionFormNotice(notice)
        return
      }
      if (result.status !== 'resumed' || result.project_id !== selectedProject.project_id || result.mission_id !== startedMission.missionId
          || !/^job-[0-9a-f-]{36}$/i.test(result.job_id)) throw new Error('A retomada retornou uma confirmação inválida.')
      setStartedMission({...startedMission,jobId:result.job_id,status:result.job_status})
      const notice = `Missão retomada como novo job ${result.job_id} (${result.job_status}).`
      if (isAcp) setAcpMissionNotice(notice)
      else setMissionFormNotice(notice)
      await refresh(selectedProject.project_id)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Não foi possível retomar a missão.'
      if (isAcp) setAcpMissionError(message)
      else setMissionFormError(message)
    } finally { setMissionStarting(false) }
  }, [refresh, selectedProject, startedMission])

  const resumePersistedAcpMission = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject || !missionStatus || !canResumeExpandedAcp
        || missionStatus.project_id !== selectedProject.project_id || missionStatus.mission_id !== expandedMissionId
        || missionStatus.job_receipts_truncated) return
    const paused = missionStatus.job_receipts.filter(receipt => receipt.status === 'paused')
    if (paused.length !== 1) return
    setAcpMissionError(null)
    setAcpMissionNotice(null)
    setMissionStarting(true)
    try {
      const result = await bridge.dz23Missions.resume(selectedProject.project_id, missionStatus.mission_id)
      if (selectedProjectRef.current !== selectedProject.project_id) return
      if (result.status === 'cancelled') {
        setAcpMissionNotice('A missão permaneceu pausada; a retomada foi cancelada no diálogo nativo.')
        return
      }
      if (result.status !== 'resumed' || result.project_id !== selectedProject.project_id
          || result.mission_id !== missionStatus.mission_id || !/^job-[0-9a-f-]{36}$/i.test(result.job_id)) {
        throw new Error('A retomada recuperada retornou uma confirmação inválida.')
      }
      setStartedMission({projectId:selectedProject.project_id,missionId:missionStatus.mission_id,jobId:result.job_id,status:result.job_status,mode:'acp'})
      setCanResumeExpandedAcp(false)
      setAcpMissionNotice(`Missão ACP retomada como novo job ${result.job_id} (${result.job_status}).`)
      const updatedStatus = await bridge.dz23Missions.status(selectedProject.project_id, missionStatus.mission_id)
      if (selectedProjectRef.current === selectedProject.project_id && updatedStatus.mission_id === expandedMissionId) setMissionStatus(updatedStatus)
      await refresh(selectedProject.project_id)
    } catch (cause) {
      setAcpMissionError(cause instanceof Error ? cause.message : 'Não foi possível retomar a missão ACP recuperada.')
    } finally { setMissionStarting(false) }
  }, [canResumeExpandedAcp, expandedMissionId, missionStatus, refresh, selectedProject])

  const refreshCurrentMissionStatus = useCallback(async () => {
    if (!bridge?.dz23Missions || !selectedProject || !startedMission || startedMission.projectId !== selectedProject.project_id) return
    const notice = startedMission.mode === 'acp' ? setAcpMissionNotice : setMissionFormNotice
    if (startedMission.mode === 'acp') setAcpMissionError(null)
    else setMissionFormError(null)
    setMissionStarting(true)
    try {
      const status = await bridge.dz23Missions.status(selectedProject.project_id,startedMission.missionId)
      if (selectedProjectRef.current !== startedMission.projectId) return
      if (status.project_id !== selectedProject.project_id || status.mission_id !== startedMission.missionId) throw new Error('O estado retornado não corresponde à missão atual.')
      const resolved = resolveMissionJobReceipt(startedMission.jobId,startedMission.status,status.job_receipts)
      if (!resolved) throw new Error('O job atual não aparece no histórico persistido; não foi assumido um estado de pausa.')
      if (resolved.jobId !== startedMission.jobId) {
        setStartedMission((current) => current?.projectId === startedMission.projectId && current.missionId === startedMission.missionId && current.jobId === startedMission.jobId
          ? {...current,jobId:resolved.jobId,status:resolved.status} : current)
        setMissionStatus(status)
        notice(`A missão foi retomada em outro fluxo como ${resolved.jobId} (${resolved.status}); a tela agora acompanha esse job.`)
        return
      }
      if (resolved.successorPending) {
        setStartedMission((current) => current?.projectId === startedMission.projectId && current.missionId === startedMission.missionId && current.jobId === startedMission.jobId
          ? {...current,status:resolved.status} : current)
        setMissionStatus(status)
        notice(`Este job foi retomado como ${resolved.successorPending}, mas o novo job não está no histórico carregado. Atualize o estado antes de continuar.`)
        return
      }
      const nextStatus = resolved.status
      setStartedMission((current) => current?.projectId===startedMission.projectId && current.missionId===startedMission.missionId && current.jobId===startedMission.jobId
        ? {...current,status:nextStatus} : current)
      setMissionStatus(status)
      notice(nextStatus==='pausing' ? 'A pausa continua aguardando a iteração atual terminar.' : `Estado da missão atualizado: ${nextStatus}.`)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Não foi possível atualizar o estado da missão.'
      if (startedMission.mode === 'acp') setAcpMissionError(message)
      else setMissionFormError(message)
    } finally { setMissionStarting(false) }
  }, [selectedProject, startedMission])

  useEffect(() => {
    const projectId = selectedProject?.project_id
    const missionsApi = bridge?.dz23Missions
    if (!missionsApi || !projectId || !startedMission || !shouldPollMission(startedMission.status)) return
    let current = true
    let continuePolling = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const status = await missionsApi.status(projectId, startedMission.missionId)
        if (!current || selectedProjectRef.current !== projectId) return
        if (status.project_id !== projectId || status.mission_id !== startedMission.missionId) throw new Error('A consulta de pausa retornou outra missão.')
        const resolved = resolveMissionJobReceipt(startedMission.jobId,startedMission.status,status.job_receipts)
        if (!resolved) throw new Error('O histórico não comprova o job atual. Atualize o estado para tentar novamente.')
        setStartedMission((active) => {
          if (!active || active.projectId !== startedMission.projectId || active.missionId !== startedMission.missionId || active.jobId !== startedMission.jobId) return active
          return active.jobId === resolved.jobId && active.status === resolved.status ? active : {...active,jobId:resolved.jobId,status:resolved.status}
        })
        setMissionStatus(status)
        if (!shouldPollMission(resolved.status)) {
          continuePolling = false
          const notice = resolved.successorPending
            ? `Este job foi retomado como ${resolved.successorPending}; atualize a missão para consultar o novo job.`
            : resolved.jobId !== startedMission.jobId
              ? `A missão foi retomada como ${resolved.jobId} (${resolved.status}); a tela acompanha o novo job.`
              : `Estado da missão atualizado: ${resolved.status}.`
          if (startedMission.mode === 'acp') setAcpMissionNotice(notice)
          else setMissionFormNotice(notice)
          return
        }
      } catch (cause) {
        if (current && selectedProjectRef.current === projectId) {
          const message = cause instanceof Error ? cause.message : 'Falha temporária ao consultar a missão; novas tentativas continuarão automaticamente.'
          if (startedMission.mode === 'acp') setAcpMissionError(message)
          else setMissionFormError(message)
        }
      } finally {
        if (current && continuePolling && selectedProjectRef.current === projectId) timer = setTimeout(() => void poll(), 2500)
      }
    }
    timer = setTimeout(() => void poll(), 2500)
    return () => { current = false; if (timer) clearTimeout(timer) }
  }, [selectedProject?.project_id, startedMission])

  if (!hasBackend) return <div className="m-auto max-w-lg p-8 text-center text-sm text-muted">A lista de missões está disponível no aplicativo desktop.</div>

  const missionMap = new Map((result?.missions.filter(isMission) ?? []).map((mission) => [`${mission.project_id}:${mission.mission_id}`, mission]))
  const missions = [...missionMap.values()]
  return (
    <section className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8" aria-labelledby="missions-title">
      <div className="mx-auto max-w-4xl">
        <div className="mb-4">
          <Button type="button" size="sm" variant="secondary" disabled={inspectingContext || !bridge?.dz23Missions} onClick={() => void inspectContext()}>
            {inspectingContext ? 'Verificando contexto…' : 'Verificar contexto portátil'}
          </Button>
          {inspectionNotice && <p role="status" className="mt-2 break-all text-xs text-muted">{inspectionNotice}</p>}
        </div>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 id="missions-title" className="text-xl font-semibold text-fg">Missões</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted">Consulte o histórico de uma pasta autorizada, inicie uma resposta textual por API/OAuth ou delegue uma missão ACP local com executor e revisor separados.</p>
            {startedMission && startedMission.projectId===selectedProject?.project_id && startedMission.mode==='unknown' && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted"><span>Missão reconciliada: {startedMission.missionId} ({startedMission.status}).</span><Button size="sm" variant="secondary" disabled={missionStarting} onClick={() => void cancelProviderMission()}>Cancelar missão reconciliada</Button></div>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {projects.length > 0 && <label className="flex min-w-48 flex-col gap-1 text-xs text-muted">
              Projeto
              <select
                aria-label="Projeto autorizado"
                className="h-9 rounded-md border border-line bg-surface px-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                value={selectedProjectId}
                disabled={projectsLoading || projectPicking || memoryErasureLoading}
                onChange={(event) => selectProject(event.target.value)}
              >
                {projects.filter((project) => project.available).map((project) => <option key={project.project_id} value={project.project_id}>{project.name}</option>)}
              </select>
            </label>}
            <Button size="sm" variant="secondary" onClick={() => void addProject()} disabled={projectPicking || projectsLoading}>
              <FolderPlus className="size-3.5" /> {projectPicking ? 'Autorizando…' : 'Adicionar pasta'}
            </Button>
            <Button size="sm" onClick={() => void refresh()} disabled={!selectedProject?.available || loading || projectsLoading}>
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
            </Button>
          </div>
        </div>
        {selectedProject?.available && <section aria-labelledby="memory-erasure-title" className="mb-5 rounded-lg border border-danger/30 bg-danger/5 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-2xl">
              <h2 id="memory-erasure-title" className="flex items-center gap-2 font-medium text-fg"><AlertTriangle className="size-4 text-danger" /> Apagar memória do Parallax do projeto</h2>
              <p className="mt-1 text-sm text-muted">Apaga o histórico e os dados de memória associados à pasta selecionada. Os arquivos do workspace não são alterados. Backups manuais fora dos locais automáticos não podem ser verificados.</p>
            </div>
            <Button type="button" variant="secondary" disabled={memoryErasureLoading} onClick={() => void previewMemoryErasure()}>
              {memoryErasureLoading ? 'Verificando…' : 'Pré-visualizar apagamento'}
            </Button>
          </div>
          {memoryErasureError && <p role="alert" className="mt-3 text-sm text-danger">{memoryErasureError}</p>}
          {memoryErasurePreview && <div className="mt-3 rounded-md border border-line bg-surface p-3 text-sm">
            <p>Prévia válida por {memoryErasurePreview.expires_in_seconds} segundos. Missões verificadas: {memoryErasurePreview.missions_checked}; jobs ativos: {memoryErasurePreview.active_jobs}; leases ativos: {memoryErasurePreview.live_leases}; estado ativo órfão: {memoryErasurePreview.orphaned_active_state ? 'sim' : 'não'}.</p>
            <p className="mt-1 text-muted">Backups automáticos: {memoryErasurePreview.automatic_backups}. Backups manuais externos: NOT_VERIFIED.</p>
            {memoryErasurePreview.blocked
              ? <p className="mt-2 text-danger">Apagamento bloqueado por atividade ou estado ativo. Cancele os jobs e libere os leases manualmente no controle da missão; depois gere outra prévia.</p>
              : <div className="mt-3 flex flex-wrap items-center gap-3"><p className="text-xs text-danger">A confirmação abre um diálogo nativo e apaga os dados de memória deste projeto.</p><Button type="button" disabled={memoryErasureLoading} onClick={() => void confirmMemoryErasure()}>Confirmar apagamento…</Button></div>}
          </div>}
          {memoryErasureResult?.status === 'cancelled' && <p role="status" className="mt-3 text-sm text-muted">Apagamento cancelado; os dados foram preservados.</p>}
          {memoryErasureResult?.status === 'erased' && <p role="status" className="mt-3 text-sm text-fg">Memória apagada: {memoryErasureResult.receipt.removed_entries} entradas, {memoryErasureResult.receipt.removed_missions} missões; backups automáticos reescritos: {memoryErasureResult.receipt.automatic_backups.files_rewritten}/{memoryErasureResult.receipt.automatic_backups.files_seen}. Backups manuais externos: NOT_VERIFIED.</p>}
        </section>}
        {pendingStarts.length > 0 && <aside className="mb-5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4" aria-label="Inícios de missão pendentes">
          <h2 className="font-medium text-fg">Inícios que precisam de reconciliação</h2>
          <p className="mt-1 text-sm text-muted">A consulta é somente leitura. Um resultado desconhecido não confirma que a execução falhou.</p>
          <ul className="mt-3 space-y-2">{pendingStarts.map((item) => <li key={item.mission_id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="font-mono">{item.mission_id} <span className="font-sans text-muted">· {dateLabel(item.created_at)}</span></span>
            <Button type="button" disabled={reconcilingMissionId !== null} onClick={() => void reconcileStart(item.mission_id)}>
              {reconcilingMissionId === item.mission_id ? 'Consultando…' : 'Reconciliar'}
            </Button>
          </li>)}</ul>
          {reconciliation && <p role="status" className="mt-3 text-sm text-muted">{reconciliation.outcome === 'admitted'
            ? `Job confirmado: ${reconciliation.jobs.map((job) => `${job.job_id} (${job.status})`).join(', ')}`
            : `Ainda inconclusivo (${reconciliation.evidence}). Não repita o início até confirmar o estado.`}</p>}
        </aside>}

        {selectedProjectId && <section aria-label="Identidade local do projeto" className="mb-4 rounded-lg border border-line bg-surface p-3 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Pasta e estado Git local</p>
          {inspectionLoading && <p role="status" className="mt-2 text-muted">Verificando a raiz e o estado local…</p>}
          {inspectionError && <p role="alert" className="mt-2 text-danger">{inspectionError}</p>}
          {projectInspection && <>
            <p className="mt-2 break-all font-mono text-xs text-fg" title={projectInspection.root}>{projectInspection.root}</p>
            {projectInspection.repository.status === 'git' && <p className="mt-2 text-muted">
              Repositório: <span className="break-all text-fg">{projectInspection.repository.root}</span>
              {' · Branch: '}<span className="text-fg">{projectInspection.repository.branch ?? 'HEAD destacado'}</span>
              {' · Base: '}<span className="font-mono text-fg">{projectInspection.repository.head?.slice(0, 12) ?? 'sem commit'}</span>
              {' · Alterações: '}<span className="text-fg">{projectInspection.repository.changed}</span>
              {' (staged '}{projectInspection.repository.staged}{', unstaged '}{projectInspection.repository.unstaged}{', novos '}{projectInspection.repository.untracked}{', conflitos '}{projectInspection.repository.conflicted}{')'}
            </p>}
            {projectInspection.repository.status === 'not_git' && <p className="mt-2 text-muted">Esta pasta não pertence a um repositório Git reconhecido.</p>}
            {projectInspection.repository.status === 'unavailable' && <p className="mt-2 text-muted">
              Estado Git indisponível: {projectInspection.repository.reason === 'git_unavailable' ? 'Git não foi encontrado.'
                : projectInspection.repository.reason === 'timeout' ? 'a verificação excedeu o limite de tempo.'
                  : projectInspection.repository.reason === 'output_limit' ? 'a saída excedeu o limite seguro.' : 'houve uma falha na inspeção.'}
            </p>}
            <p className="mt-2 text-xs text-muted">A inspeção não envia nomes de arquivos nem conteúdo do projeto a provedores.</p>
          </>}
        </section>}

        {selectedProject?.available && <section aria-labelledby="workspace-search-title" className="mb-5 rounded-lg border border-line bg-surface p-4">
          <h2 id="workspace-search-title" className="font-medium text-fg">Pesquisar arquivos do projeto</h2>
          <p className="mt-1 text-xs text-muted">Pesquisa local e somente leitura, limitada à pasta autorizada. O conteúdo não é enviado a provedores.</p>
          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => void searchWorkspace(event)}>
            <label className="min-w-56 flex-1 text-xs text-muted">
              Texto ou expressão regular
              <input aria-label="Texto para pesquisar no projeto" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                value={workspaceQuery} onChange={(event) => { setWorkspaceQuery(event.target.value); setWorkspaceSearch(null); setWorkspaceSearchError(null) }} maxLength={2000} required placeholder="Ex.: TODO, nome de função…" />
            </label>
            <label className="flex h-9 items-center gap-2 px-2 text-xs text-muted">
              <input type="checkbox" checked={workspaceRegex} onChange={(event) => { setWorkspaceRegex(event.target.checked); setWorkspaceSearch(null); setWorkspaceSearchError(null) }} />
              Expressão regular
            </label>
            <Button size="sm" type="submit" disabled={workspaceSearchLoading || !workspaceQuery.trim()}>
              <Search className="size-3.5" /> {workspaceSearchLoading ? 'Pesquisando…' : 'Pesquisar'}
            </Button>
          </form>
          {workspaceSearchLoading && <p role="status" className="mt-3 text-sm text-muted">Pesquisando na pasta autorizada…</p>}
          {workspaceSearchError && <p role="alert" className="mt-3 text-sm text-danger">{workspaceSearchError}</p>}
          {workspaceSearch && <div className="mt-3" aria-live="polite">
            <p role="status" className="text-xs text-muted">{workspaceSearch.results.length} resultado(s) · {workspaceSearch.files_scanned} arquivo(s) verificado(s){workspaceSearch.file_limit_reached ? ' · limite de arquivos atingido' : ''}{workspaceSearch.time_limit_reached ? ' · busca parcial: limite de tempo atingido' : ''}</p>
            {workspaceSearch.results.length === 0 ? <p className="mt-2 text-sm text-muted">Nenhum resultado nesta pasta.</p> :
              <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto">{workspaceSearch.results.map((item, index) => <li key={`${item.path}:${item.line}:${index}`} className="rounded-md border border-line p-2">
                <p className="font-mono text-xs text-accent">{item.path}:{item.line}</p>
                <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-xs text-fg">{item.text}</pre>
              </li>)}</ul>}
          </div>}
        </section>}

        {selectedProject?.available && <section ref={missionStartRef} aria-labelledby="mission-start-title" className="mb-5 rounded-lg border border-line bg-surface p-4">
          <h2 id="mission-start-title" className="font-medium text-fg">Nova delegação textual API/OAuth</h2>
            <p className="mt-1 text-xs text-muted">O primeiro modelo produz uma resposta textual e o revisor independente a audita; esses destinos não leem nem alteram arquivos do projeto. Este formulário não inicia CLIs nem aplica alterações ao workspace; use a seção ACP offline separada para missões com executor e revisor CLI. Credenciais ficam no processo principal; o Parallax pedirá consentimento antes de iniciar. Os campos de preço são estimativas inseridas por você; confirme as tarifas atuais com o provedor.</p>
          <form className="mt-4 space-y-4" onSubmit={(event) => void startProviderMission(event)}>
            <label className="block text-xs text-muted">Seleção de modelos
              <select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={missionForm.routingMode} onChange={event => setMissionForm(form => ({...form, routingMode:event.target.value as ProviderMissionForm['routingMode']}))}>
                <option value="manual">Manual — um destino fixo para cada papel</option>
                <option value="adaptive">Adaptativa — menor custo apto dentro dos destinos autorizados</option>
              </select>
            </label>
            {missionForm.routingMode === 'adaptive' && <p role="note" className="rounded-md border border-line bg-hover p-3 text-xs text-muted">A rota usa somente os modelos abaixo, os níveis de capacidade declarados e as verificações de inferência já registradas. Declaração não comprova qualidade do modelo; se nenhum destino tiver verificação, capacidade ou custo elegível, o runtime bloqueia o despacho. O revisor exclui o modelo usado pelo executor. Este modo não faz escalada automática para um alvo externo ao orçamento consentido.</p>}
            <label className="block text-xs text-muted">Objetivo
              <textarea ref={missionGoalRef} className="mt-1 min-h-20 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={missionForm.goal} onChange={(event) => setMissionForm((form) => ({...form, goal: event.target.value}))} maxLength={8000} required />
            </label>
            <label className="block text-xs text-muted">Critério de aceite
              <input className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={missionForm.acceptance} onChange={(event) => setMissionForm((form) => ({...form, acceptance: event.target.value}))} maxLength={2000} placeholder="Como a revisão deve decidir se a tarefa foi concluída?" />
            </label>
            <section aria-labelledby="provider-plan-title" className="space-y-3 rounded-md border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h3 id="provider-plan-title" className="text-sm font-medium text-fg">Etapas e dependências</h3><p className="mt-1 text-xs text-muted">Monte um DAG de 2 a 30 etapas. Etapas sem dependência podem executar em paralelo; cada auditor precisa depender de trabalho de outro destino.</p></div>
                <Button type="button" size="sm" variant="secondary" disabled={missionStarting || missionForm.planNodes.length >= 30} onClick={() => setMissionForm(form => {
                  let suffix = form.planNodes.length + 1
                  while (form.planNodes.some(node => node.id === `task-${suffix}`)) suffix++
                  const id = `task-${suffix}`
                  return {...form, planNodes:[...form.planNodes, {id, title:`Etapa ${suffix}`, role:'worker', taskType:'code', prompt:'', targetIndex:0, dependsOn:[]} ]}
                })}>Adicionar etapa</Button>
              </div>
              <ol className="space-y-3">
                {missionForm.planNodes.map((node, nodeIndex) => <li key={node.id} className="space-y-2 rounded border border-line bg-hover p-3">
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-fg">Etapa {nodeIndex + 1} · <code>{node.id}</code></span><Button type="button" size="sm" variant="secondary" disabled={missionStarting || missionForm.planNodes.length <= 2} onClick={() => setMissionForm(form => ({...form, planNodes:form.planNodes.filter(item => item.id !== node.id).map(item => ({...item, dependsOn:item.dependsOn.filter(id => id !== node.id)}))}))}>Remover</Button></div>
                <div className="grid gap-2 sm:grid-cols-3">
                    <label className="text-xs text-muted">Título<input className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={node.title} maxLength={200} onChange={event => setMissionForm(form => ({...form,planNodes:form.planNodes.map(item => item.id === node.id ? {...item,title:event.target.value} : item)}))} /></label>
                    <label className="text-xs text-muted">Papel<select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={node.role} onChange={event => setMissionForm(form => ({...form,planNodes:form.planNodes.map(item => item.id === node.id ? {...item,role:event.target.value as ProviderMissionPlanNode['role'],taskType:event.target.value === 'reviewer' ? 'review' : item.taskType} : item)}))}>{['worker','architect','backend','frontend','security','qa','devops','reviewer'].map(role => <option key={role} value={role}>{role === 'reviewer' ? 'Auditor independente' : role}</option>)}</select></label>
                    <label className="text-xs text-muted">Tipo<select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={node.taskType} onChange={event => setMissionForm(form => ({...form,planNodes:form.planNodes.map(item => item.id === node.id ? {...item,taskType:event.target.value as ProviderMissionPlanNode['taskType']} : item)}))}>{['general','code','review','design','security','testing','ops','summary'].map(type => <option key={type}>{type}</option>)}</select></label>
                  </div>
                  <label className="block text-xs text-muted">Instrução da etapa<textarea className="mt-1 min-h-16 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg" value={node.prompt} maxLength={32000} placeholder={node.role === 'reviewer' ? 'Vazio usa o objetivo e o critério de aceite' : 'Vazio usa o objetivo da missão'} onChange={event => setMissionForm(form => ({...form,planNodes:form.planNodes.map(item => item.id === node.id ? {...item,prompt:event.target.value} : item)}))} /></label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {missionForm.routingMode === 'manual' && <label className="text-xs text-muted">Destino autorizado<select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={node.targetIndex} onChange={event => setMissionForm(form => ({...form,planNodes:form.planNodes.map(item => item.id === node.id ? {...item,targetIndex:Number(event.target.value)} : item)}))}>{formTargetOptions(missionForm.targets).map(option => <option key={option.index} value={option.index}>{option.label}</option>)}</select></label>}
                    <fieldset className="text-xs text-muted"><legend>Depende de</legend><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{missionForm.planNodes.filter(other => other.id !== node.id).map(other => <label key={other.id} className="flex items-center gap-1"><input type="checkbox" checked={node.dependsOn.includes(other.id)} onChange={event => setMissionForm(form => ({...form,planNodes:form.planNodes.map(item => item.id === node.id ? {...item,dependsOn:event.target.checked ? [...item.dependsOn,other.id] : item.dependsOn.filter(id => id !== other.id)} : item)}))} />{other.title || other.id}</label>)}</div></fieldset>
                  </div>
                </li>)}
              </ol>
            </section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="text-sm font-medium text-fg">Destinos autorizados</h3><p className="text-xs text-muted">Configure de 2 a 7 modelos. Para remover um destino manual, reatribua suas etapas.</p></div>
              <Button type="button" size="sm" variant="secondary" disabled={missionStarting || missionForm.targets.length >= 7} onClick={() => setMissionForm(form => ({...form, targets:[...form.targets, {providerId:'openai',model:'',baseURL:'https://api.openai.com/v1',authSource:'key',inputPricePerMillionUsd:0,outputPricePerMillionUsd:0}]}))}>Adicionar destino</Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">{missionForm.targets.map((target, index) => <fieldset key={index} className="space-y-2 rounded-md border border-line p-3">
              <legend className="px-1 text-sm font-medium text-fg">Destino {index + 1}</legend>
              {missionForm.targets.length > 2 && <Button type="button" size="sm" variant="secondary"
                disabled={missionStarting || (missionForm.routingMode === 'manual' && missionForm.planNodes.some(node => node.targetIndex === index))}
                onClick={() => setMissionForm(form => {
                  if (form.targets.length <= 2 || (form.routingMode === 'manual' && form.planNodes.some(node => node.targetIndex === index))) return form
                  return {...form, targets:form.targets.filter((_, i) => i !== index), planNodes:form.planNodes.map(node => ({...node, targetIndex:node.targetIndex === index ? 0 : node.targetIndex > index ? node.targetIndex - 1 : node.targetIndex}))}
                })}>Remover destino</Button>}
              <label className="block text-xs text-muted">Provedor
                <select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={target.providerId} onChange={(event) => {
                  const providerId = event.target.value
                  setMissionForm((form) => ({...form, targets: form.targets.map((item, itemIndex) => itemIndex === index
                    ? selectMissionProvider(providerId, configuredProviders)
                    : item) as ProviderMissionForm['targets']}))
                }}>
                  {MISSION_PROVIDER_IDS.map((provider) => <option key={provider}>{provider}</option>)}
                </select>
              </label>
              <label className="block text-xs text-muted">Modelo
                <input className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg" value={target.model} onChange={(event) => setMissionForm((form) => ({...form, targets: form.targets.map((item, itemIndex) => itemIndex === index ? {...item, model: event.target.value} : item) as ProviderMissionForm['targets']}))} maxLength={256} required />
              </label>
              <label className="block text-xs text-muted">URL base HTTPS
                <input type="url" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg" value={target.baseURL} onChange={(event) => setMissionForm((form) => ({...form, targets: form.targets.map((item, itemIndex) => itemIndex === index ? {...item, baseURL: event.target.value} : item) as ProviderMissionForm['targets']}))} required />
              </label>
              <label className="block text-xs text-muted">Autenticação
                <select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={target.authSource} onChange={(event) => setMissionForm((form) => ({...form, targets: form.targets.map((item, itemIndex) => itemIndex === index ? {...item, authSource: event.target.value as 'key' | 'oauth'} : item) as ProviderMissionForm['targets']}))}>
                  <option value="key">Chave API já guardada</option><option value="oauth">OAuth conectado</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted">Entrada US$/1M<input type="number" min="0" step="any" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={target.inputPricePerMillionUsd} onChange={(event) => setMissionForm((form) => ({...form, targets: form.targets.map((item, itemIndex) => itemIndex === index ? {...item, inputPricePerMillionUsd: Number(event.target.value)} : item) as ProviderMissionForm['targets']}))} required /></label>
                <label className="text-xs text-muted">Saída US$/1M<input type="number" min="0" step="any" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={target.outputPricePerMillionUsd} onChange={(event) => setMissionForm((form) => ({...form, targets: form.targets.map((item, itemIndex) => itemIndex === index ? {...item, outputPricePerMillionUsd: Number(event.target.value)} : item) as ProviderMissionForm['targets']}))} required /></label>
              </div>
              {missionForm.routingMode === 'adaptive' && <div className="grid gap-2 rounded border border-line p-2 sm:grid-cols-2">
                {MISSION_TASK_TYPES.map(taskType => <fieldset key={taskType} className="space-y-1">
                  <legend className="text-xs font-medium text-fg">Níveis declarados para {{general:'geral',code:'código',review:'revisão',design:'arquitetura',security:'segurança',testing:'testes',ops:'operações',summary:'resumo'}[taskType]}</legend>
                  <div className="flex flex-wrap gap-2">{([1,2,3,4] as const).map(level => <label key={level} className="flex items-center gap-1 text-xs text-muted">
                    <input type="checkbox" checked={target.complexityByTaskType?.[taskType]?.includes(level) ?? false} onChange={event => setMissionForm(form => ({...form, targets:form.targets.map((item,itemIndex) => {
                      if (itemIndex !== index) return item
                      const current = item.complexityByTaskType?.[taskType] ?? []
                      const levels = event.target.checked ? [...current, level].sort() as Array<1|2|3|4> : current.filter(value => value !== level)
                      const complexityByTaskType = {...item.complexityByTaskType}
                      if (levels.length) complexityByTaskType[taskType] = levels
                      else delete complexityByTaskType[taskType]
                      return {...item, complexityByTaskType:Object.keys(complexityByTaskType).length ? complexityByTaskType : undefined}
                    }) as ProviderMissionForm['targets']}))} />{level}</label>)}</div>
                </fieldset>)}
                <p className="text-[11px] text-muted sm:col-span-2">Níveis informados por você. A rota ainda exige modelo verificado, custo conhecido e saldo disponível.</p>
              </div>}
            </fieldset>)}</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs text-muted">Limite contábil diário (US$, até 0,10)<input type="number" min="0.001" max="0.1" step="0.001" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={missionForm.dailyLimitUsd} onChange={(event) => setMissionForm((form) => ({...form, dailyLimitUsd: Number(event.target.value), callLimitUsd: Math.min(form.callLimitUsd, Number(event.target.value))}))} required /></label>
              <label className="text-xs text-muted">Limite contábil por chamada (US$)<input type="number" min="0.001" max="0.1" step="0.001" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={missionForm.callLimitUsd} onChange={(event) => setMissionForm((form) => ({...form, callLimitUsd: Number(event.target.value)}))} required /></label>
              <label className="text-xs text-muted">Máximo de chamadas<input type="number" min={missionForm.planNodes.length} max="100" step="1" className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={missionForm.maxCalls} onChange={(event) => setMissionForm((form) => ({...form, maxCalls: Number(event.target.value)}))} required /></label>
            </div>
            <p className="rounded-md bg-hover p-3 text-xs text-muted">O limite usa preços e uso reportados para contabilização local. Ele não limita a fatura do provedor nem garante o custo final; confira os valores na tela nativa de consentimento.</p>
            {missionFormError && <p role="alert" className="text-sm text-danger">{missionFormError}</p>}
            {missionFormNotice && <p role="status" className="text-sm text-muted">{missionFormNotice}</p>}
            <div className="flex flex-wrap gap-2"><Button type="submit" disabled={missionStarting || !missionForm.goal.trim() || missionForm.targets.some((item) => !item.model.trim())}>{missionStarting ? 'Iniciando…' : 'Revisar consentimento e iniciar'}</Button>
              {startedMission?.projectId===selectedProject?.project_id && startedMission.mode==='provider' && <>
                {!['queued','running','paused','pausing'].includes(startedMission.status) && <p role="status" className="basis-full text-xs text-muted">A execução atual está {missionJobStatusLabel(startedMission.status)}. Consulte os detalhes da missão para ver o resultado ou reconciliar o job.</p>}
                {startedMission.status==='paused'
                  ? <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void resumeCurrentMission()}>Retomar missão</Button>
                  : startedMission.status==='pausing'
                    ? <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void refreshCurrentMissionStatus()}>{missionStarting?'Consultando…':'Verificar pausa'}</Button>
                    : ['queued','running'].includes(startedMission.status) && <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void pauseCurrentMission()}>Pausar missão</Button>}
                <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void cancelProviderMission()}>Cancelar missão atual</Button>
                <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void refreshCurrentMissionStatus()}>Atualizar estado da missão</Button>
              </>}</div>
          </form>
        </section>}

        {selectedProject?.available && <section aria-labelledby="acp-mission-title" className="mb-5 rounded-lg border border-line bg-surface p-4">
          <h2 id="acp-mission-title" className="font-medium text-fg">Missão ACP local · executor + revisor</h2>
          <p className="mt-1 text-xs text-muted">Use perfis ACP em containers sem rede e sem credenciais API/OAuth. CLIs que precisem autenticar em serviços remotos não funcionarão neste modo. O executor pode propor mudanças em staging em memória; o revisor é somente leitura. Nada é aplicado automaticamente. Importe apenas imagens cuja origem você verificou.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={acpProfileBusy || !bridge?.dz23AcpProfiles} onClick={() => void importAcpProfile()}>{acpProfileBusy ? 'Verificando perfil…' : 'Importar perfil ACP'}</Button>
            <span className="text-xs text-muted">A verificação solicita confirmação nativa, não inicia o agente e não faz pull da imagem.</span>
          </div>
          {acpProfilesError && <p role="alert" className="mt-2 text-xs text-danger">{acpProfilesError}</p>}
          {acpProfileNotice && <p role="status" className="mt-2 text-xs text-muted">{acpProfileNotice}</p>}
          {acpProfiles.length > 0 && <ul aria-label="Perfis ACP cadastrados" className="mt-3 space-y-2">{acpProfiles.map(profile => <li key={profile.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line p-2 text-xs">
            <span className="min-w-0 break-all text-fg">{profile.cliAdapter ? `CLI declarado ${profile.cliAdapter.catalogId} v${profile.cliAdapter.version} · ` : ''}{profile.version} · {profile.image} · {profile.executable}</span>
            <Button type="button" size="sm" variant="secondary" disabled={acpProfileBusy} onClick={() => void removeAcpProfile(profile)}>Remover perfil</Button>
          </li>)}</ul>}
          <div className="mt-4 border-t border-line pt-4">
            <Dz23AcpRoutingSettings profiles={acpProfiles} metadata={acpRoutingMetadata} disabled={acpProfileBusy || missionStarting || !bridge?.dz23AcpProfiles}
              onSave={saveAcpRoutingMetadata} onRemove={removeAcpRoutingMetadata} />
          </div>
          {acpProfiles.length < 2 ? <p className="mt-3 text-sm text-muted">Cadastre pelo menos dois perfis ACP distintos acima para habilitar execução e revisão em perfil separado. O Parallax valida IDs diferentes; a identidade real de modelo/provedor ainda não é verificada.</p> : <form className="mt-4 space-y-4" onSubmit={(event) => void startAcpMission(event)}>
            <p role="note" className="text-xs text-muted">Esta revisão usa um perfil distinto e acesso somente leitura. A identidade real do modelo/provedor ainda não é verificada, portanto a independência entre modelos não está comprovada.</p>
            <label className="block text-xs text-muted">Seleção de perfis
              <select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={acpMissionForm.routingMode} onChange={event=>setAcpMissionForm(form=>({...form,routingMode:event.target.value as 'manual'|'adaptive'}))}>
                <option value="manual">Manual — escolher executor e revisor</option>
                <option value="adaptive">Adaptativa — escolher por complexidade, capacidade e custo declarados</option>
              </select>
            </label>
            {acpMissionForm.routingMode === 'adaptive' && <div className="space-y-2 rounded-md border border-line p-3">
              <p role="note" className="text-xs text-muted">O Parallax estima a complexidade com os mesmos sinais do roteador do DZ23 e escolhe o menor custo declarado elegível. Disponibilidade do perfil é revalidada localmente; identidade/modelo e a referência de custo continuam declarações do operador. A autorização nativa mostrará os perfis efetivamente selecionados antes de iniciar.</p>
              {acpProfiles.map(profile=>{
                const metadata=acpRoutingMetadata.find(item=>item.profileId===profile.id)
                return <label key={profile.id} className={`flex gap-2 text-xs ${metadata?'text-fg':'text-muted'}`}>
                  <input type="checkbox" disabled={!metadata} checked={acpMissionForm.candidateProfileIds.includes(profile.id)} onChange={event=>setAcpMissionForm(form=>({...form,
                    candidateProfileIds:event.target.checked?[...new Set([...form.candidateProfileIds,profile.id])]:form.candidateProfileIds.filter(id=>id!==profile.id)}))} />
                  <span className="min-w-0 break-all">{profile.cliAdapter ? `CLI declarado ${profile.cliAdapter.catalogId} v${profile.cliAdapter.version} · ` : ''}{profile.version} · {metadata?`${metadata.declaredVendor}/${metadata.declaredModel}; tipos ${metadata.capabilities.join(', ')}; níveis ${metadata.supportedComplexity.join(', ')}; custo USD ${metadata.usdPerDispatch} (${metadata.costSource})`:'sem metadados de roteamento'}</span>
                </label>
              })}
              <p className="text-xs text-muted">Os metadados dos candidatos são declarações salvas e consentidas; eles não autenticam o modelo executado nem provam a cobrança real.</p>
            </div>}
            <label className="block text-xs text-muted">Tipo da tarefa do executor
              <select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={acpMissionForm.taskType} onChange={event=>setAcpMissionForm(form=>({...form,taskType:event.target.value as typeof form.taskType}))}>
                {MISSION_TASK_TYPES.filter(type=>type!=='review').map(type=><option key={type} value={type}>{type}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted">Objetivo
              <textarea className="mt-1 min-h-20 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={acpMissionForm.goal} onChange={event => setAcpMissionForm(form => ({...form,goal:event.target.value}))} maxLength={8000} required />
            </label>
            <label className="block text-xs text-muted">Critério de aceite
              <input className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={acpMissionForm.acceptance} onChange={event => setAcpMissionForm(form => ({...form,acceptance:event.target.value}))} maxLength={2000} placeholder="Opcional; sem critério, o objetivo será usado" />
            </label>
            {acpMissionForm.routingMode === 'manual' && <div className="grid gap-3 md:grid-cols-2">
              {(['executorProfileId','reviewerProfileId'] as const).map((field,index)=><label key={field} className="block text-xs text-muted">{index===0?'Perfil executor':'Perfil revisor (somente leitura)'}
                <select className="mt-1 h-9 w-full rounded-md border border-line bg-surface px-2 text-sm text-fg" value={acpMissionForm[field]} onChange={event=>setAcpMissionForm(form=>({...form,[field]:event.target.value}))}>
                  {acpProfiles.map(profile=><option key={profile.id} value={profile.id} disabled={field==='reviewerProfileId'&&profile.id===acpMissionForm.executorProfileId||field==='executorProfileId'&&profile.id===acpMissionForm.reviewerProfileId}>{profile.cliAdapter ? `CLI ${profile.cliAdapter.catalogId} v${profile.cliAdapter.version} · ` : ''}{profile.version} · {profile.image}</option>)}
                </select>
              </label>)}
            </div>}
            <AcpSelectionReadiness
              key={JSON.stringify(acpMissionForm.routingMode === 'manual' ? [acpMissionForm.executorProfileId, acpMissionForm.reviewerProfileId] : acpMissionForm.candidateProfileIds)}
              ids={acpMissionForm.routingMode === 'manual' ? [acpMissionForm.executorProfileId, acpMissionForm.reviewerProfileId] : acpMissionForm.candidateProfileIds}
              verify={bridge?.dz23AcpProfiles?.verifySelection}
            />
            {acpMissionError && <p role="alert" className="text-sm text-danger">{acpMissionError}</p>}
            {acpMissionNotice && <p role="status" className="text-sm text-muted">{acpMissionNotice}</p>}
            <div className="flex flex-wrap gap-2"><Button type="submit" disabled={missionStarting||!acpMissionForm.goal.trim()||
              (acpMissionForm.routingMode==='manual'&&(!acpMissionForm.executorProfileId||!acpMissionForm.reviewerProfileId||acpMissionForm.executorProfileId===acpMissionForm.reviewerProfileId))||
              (acpMissionForm.routingMode==='adaptive'&&acpMissionForm.candidateProfileIds.length<2)}>{missionStarting?'Iniciando…':'Revisar consentimento e iniciar ACP'}</Button>
              {startedMission?.projectId===selectedProject?.project_id && startedMission.mode==='acp' && <>
                {!['queued','running','paused','pausing'].includes(startedMission.status) && <p role="status" className="basis-full text-xs text-muted">A execução ACP atual está {missionJobStatusLabel(startedMission.status)}. Consulte os detalhes da missão para ver o resultado ou reconciliar o job.</p>}
                {startedMission.status==='paused'
                  ? <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void resumeCurrentMission()}>Retomar missão ACP</Button>
                  : startedMission.status==='pausing'
                    ? <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void refreshCurrentMissionStatus()}>{missionStarting?'Consultando…':'Verificar pausa'}</Button>
                    : ['queued','running'].includes(startedMission.status) && <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void pauseCurrentMission()}>Pausar missão ACP</Button>}
                <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void cancelProviderMission()}>Cancelar missão atual</Button>
                <Button type="button" variant="secondary" disabled={missionStarting} onClick={() => void refreshCurrentMissionStatus()}>Atualizar estado da missão ACP</Button>
              </>}</div>
          </form>}
        </section>}

        {error && <div role="alert" className="mb-4 rounded-lg border border-danger/40 bg-danger-soft p-3 text-sm text-danger">{error}</div>}
        {projectsLoading && <p role="status" className="py-8 text-center text-sm text-muted">Carregando pastas autorizadas…</p>}
        {!projectsLoading && projects.length === 0 && !error && <div className="rounded-xl border border-line bg-surface p-8 text-center">
          <p className="font-medium text-fg">Nenhuma pasta autorizada</p>
          <p className="mt-1 text-sm text-muted">Adicione uma pasta para vincular as missões futuras desse projeto.</p>
        </div>}
        {projects.some((project) => !project.available) && !selectedProject?.available && <div role="status" className="mb-4 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning">
          Uma pasta registrada foi movida, removida ou substituída. Selecione-a novamente para confirmar sua identidade e recuperar o acesso ao vínculo local.
        </div>}
        {loading && selectedProject && !result && <p role="status" className="py-8 text-center text-sm text-muted">Carregando missões de {selectedProject.name}…</p>}
        {!loading && !error && result && missions.length === 0 && (
          <div className="rounded-xl border border-line bg-surface p-8 text-center">
            <p className="font-medium text-fg">Nenhuma missão encontrada em {selectedProject?.name ?? 'este projeto'}</p>
            <p className="mx-auto mt-1 max-w-xl text-sm text-muted">Você pode iniciar uma missão por API/OAuth ou uma missão ACP local com perfis separados de executor e revisor. No fluxo ACP atual, o executor só propõe alterações em staging; elas não são aplicadas automaticamente ao projeto.</p>
            {selectedProject?.available && <Button type="button" className="mt-4" onClick={() => {
              missionStartRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'})
            }}>Ver opções de missão</Button>}
          </div>
        )}
        <div className="space-y-3">
          {missions.map((mission) => (
            <article key={`${mission.project_id}:${mission.mission_id}`} className="rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-medium text-fg">{mission.mission_id}</h2>
                <span className="rounded-md bg-hover px-2 py-1 text-xs text-muted">{mission.status}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-fg">{mission.goal || 'Objetivo não informado'}</p>
              {mission.next_action && <p className="mt-2 text-sm text-muted"><span className="font-medium">Próxima ação registrada:</span> {mission.next_action}</p>}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
                <span>Projeto: {mission.project_id}</span>
                <span>Atualizada: {dateLabel(mission.updated_at)}</span>
                {mission.loop_status && <span>Loop: {mission.loop_status}</span>}
                {mission.dag && <span>Grafo: {mission.dag.done}/{mission.dag.nodes} concluídas · {mission.dag.failed} falhas</span>}
              </div>
              <div className="mt-3">
                <Button size="sm" variant="secondary" onClick={() => void toggleMissionStatus(mission.mission_id)} disabled={statusLoading}>
                  {statusLoading && expandedMissionId === mission.mission_id ? 'Carregando…' : expandedMissionId === mission.mission_id ? 'Ocultar detalhes' : 'Ver detalhes'}
                </Button>
                {expandedMissionId === mission.mission_id && statusLoading && <p role="status" className="mt-3 text-xs text-muted">Lendo resumo da missão…</p>}
                {expandedMissionId === mission.mission_id && missionStatus && <div className="mt-3 rounded-lg border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium text-fg">Estado registrado · sequência {missionStatus.sequence ?? 'não informada'}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="secondary" disabled={exportingHandoff} onClick={() => void exportMissionHandoff(mission.mission_id)}><Download size={14} />{exportingHandoff ? 'Preparando handoff…' : 'Exportar handoff da missão'}</Button>
                      <Button type="button" size="sm" variant="secondary" disabled={exportingContext} onClick={() => void exportPortableContext(mission.mission_id)}><Download size={14} />{exportingContext ? 'Preparando contexto…' : 'Exportar contexto portátil'}</Button>
                    </div>
                  </div>
                  {handoffNotice && <p role="status" className="mt-2 text-xs text-muted">{handoffNotice}</p>}
                  {contextNotice && <p role="status" className="mt-2 break-all text-xs text-muted">{contextNotice}</p>}
                  {canResumeExpandedAcp && !missionStatus.job_receipts_truncated && missionStatus.job_receipts.filter(receipt => receipt.status === 'paused').length === 1 && <div className="mt-3 rounded-md border border-line p-3">
                    <p className="text-xs text-muted">Há uma missão ACP pausada com vínculo de perfis persistido. O Parallax vai revalidar os perfis e pedir confirmação antes de retomar; a retomada pode executar novas chamadas do agente.</p>
                    <Button type="button" size="sm" variant="secondary" className="mt-2" disabled={missionStarting} onClick={() => void resumePersistedAcpMission()}>
                      {missionStarting ? 'Verificando e retomando…' : 'Retomar missão ACP pausada'}
                    </Button>
                  </div>}
                  <p className="mt-1 text-muted">Critérios: {missionStatus.counts.acceptance_criteria} · concluídas: {missionStatus.counts.completed_tasks} · ativas: {missionStatus.counts.active_tasks} · bloqueadas: {missionStatus.counts.blocked_tasks}</p>
                  <MissionJobReceipts receipts={missionStatus.job_receipts} truncated={missionStatus.job_receipts_truncated} />
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-surface p-2">
                      <p className="font-medium text-fg">Uso registrado</p>
                      {missionStatus.usage ? <p className="mt-1 text-muted">{missionStatus.usage.calls} chamadas · {missionStatus.usage.total_tokens} tokens · {formatRecordedCost(missionStatus.usage.cost_usd)} · {missionStatus.usage.unknown_cost_calls} chamadas sem custo informado</p> : <p className="mt-1 text-muted">Sem resumo de uso disponível.</p>}
                    </div>
                    <div className="rounded-md bg-surface p-2">
                      <p className="font-medium text-fg">Reservas ativas</p>
                      <p className="mt-1 text-muted">{missionStatus.active_reservations.count} reservas · {missionStatus.active_reservations.calls} chamadas · {missionStatus.active_reservations.tokens} tokens · até US$ {missionStatus.active_reservations.reserved_cost_usd.toFixed(4)} reservados</p>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-muted">Uso registrado e reservas ativas são valores distintos. Quota informada pelo provedor: não reportada.</p>
                  {missionStatus.next_action && <p className="mt-2 text-muted"><span className="font-medium">Próxima ação:</span> {missionStatus.next_action}</p>}
                  {missionStatus.staged_proposals.length > 0 && <section aria-label="Propostas staged de agentes" className="mt-4 border-t border-line pt-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-medium text-fg">Alterações propostas · ainda não aplicadas</h3>
                        <p className="mt-1 text-xs text-muted">{missionStatus.staged_proposals.reduce((count, proposal) => count + proposal.changes.length, 0)} arquivos propostos em {missionStatus.staged_proposals.length} tarefa(s).</p>
                      </div>
                      {missionStatus.can_discard_staged_proposals && <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" disabled={exportingProposals} onClick={() => void exportStagedProposals()}>
                          <Download size={14} />{exportingProposals ? 'Exportando…' : 'Exportar pacote de revisão'}
                        </Button>
                        <Button variant="danger" size="sm" disabled={discardingProposals} onClick={() => void discardStagedProposals()}>
                          {discardingProposals ? 'Descartando…' : 'Descartar propostas'}
                        </Button>
                      </div>}
                    </div>
                    <p className="mt-1 text-xs text-muted">O agente preparou essas mudanças em staging. Nenhuma delas foi gravada no projeto.</p>
                    <p className="mt-1 text-xs text-muted">A exportação inclui diff unificado, conteúdo base/proposto e hashes para revisão. Ela não altera o projeto; confirme a base e a autorização antes de integrar manualmente.</p>
                    {!missionStatus.can_discard_staged_proposals && <p className="mt-1 text-xs text-muted">O descarte será liberado quando a missão e todas as tarefas chegarem a um estado terminal.</p>}
                    <div className="mt-3 space-y-3">
                      {missionStatus.staged_proposals.map((proposal) => <div key={proposal.task_id} className="rounded-md border border-line p-3">
                        <p className="text-sm font-medium text-fg">{proposal.title} · tarefa {proposal.task_id}</p>
                        <div className="mt-2 space-y-2">
                          {proposal.changes.map((change) => <StagedProposalFile key={change.path} change={change} />)}
                        </div>
                      </div>)}
                    </div>
                  </section>}
                  {proposalNotice && <p role="status" aria-live="polite" className="mt-3 text-sm text-muted">{proposalNotice}</p>}
                </div>}
              </div>
            </article>
          ))}
        </div>
        {result && result.total > missions.length && <div className="mt-4 flex flex-col items-center gap-2">
          <p className="text-xs text-muted">Exibindo {missions.length} de {result.total} missões.</p>
          {result.next_cursor && <Button size="sm" onClick={() => void loadMore()} disabled={loading || loadingMore}>
            <RefreshCw className={`size-3.5 ${loadingMore ? 'animate-spin' : ''}`} /> {loadingMore ? 'Carregando…' : 'Carregar mais'}
          </Button>}
        </div>}
      </div>
    </section>
  )
}
