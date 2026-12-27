import { useCallback, useEffect, useRef, useState } from 'react'
import { AgentRuntimePanel, type RuntimeCli, type RuntimeCliPatchArtifact, type RuntimeMission, type RuntimeMissionReadiness, type RuntimeOperation, type RuntimeTool, type RuntimeWorkspace } from './components/AgentRuntimePanel'
import { AgentWorkspace } from './components/AgentWorkspace'
import { ChatGPTWelcome } from './components/ChatGPTWelcome'
import { CompareDialog } from './components/CompareDialog'
import { Dz23Missions } from './components/Dz23Missions'
import { InferencePanel } from './components/InferencePanel'
import { NewCompareDialog } from './components/NewCompareDialog'
import { SettingsDialog } from './components/settings/SettingsDialog'
import { Sidebar, suggestGroupModels } from './components/Sidebar'
import { Logo } from './components/ui'
import { Workspace } from './components/Workspace'
import { startDemo } from './lib/engine'
import { saveProviderResult } from './lib/save-provider-result'
import { linkPreparedCliPatchApproval } from './cli-patch-approval-link'
import { useStore } from './store'

const params = new URLSearchParams(window.location.search)

function useTheme() {
  const theme = useStore((s) => s.settings.theme)
  useEffect(() => {
    const forced = params.get('theme')
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const mode = forced === 'dark' || forced === 'light' ? forced : theme
      const dark = mode === 'dark' || (mode === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}

function useShortcuts(onOpenChat: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const state = useStore.getState()
      const key = event.key.toLowerCase()
      if (key === 'n' && !event.shiftKey) {
        event.preventDefault()
        onOpenChat()
        state.createSession({ kind: 'chat', placement: 'replace' })
      } else if (key === 'n' && event.shiftKey && state.settings.features.groupChat) {
        event.preventDefault()
        onOpenChat()
        state.createSession({ kind: 'group', models: suggestGroupModels(state), placement: 'replace' })
      } else if (key === 'b') {
        event.preventDefault()
        state.toggleSidebar()
      } else if (key === ',') {
        event.preventDefault()
        if (state.settingsOpen) state.closeSettings()
        else state.openSettings()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onOpenChat])
}

let demoStarted = false

/**
 * A CLI installed while Parallax is open shows up on its own: detection runs
 * again when the window regains focus (the main process caches it for 60 s).
 */
function useCliRescan(hydrated: boolean) {
  useEffect(() => {
    if (!hydrated) return
    const onFocus = () => void useStore.getState().scanCliAgents()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [hydrated])
}

export default function App() {
  const hydrated = useStore((s) => s.hydrated)
  const [view, setView] = useState<'chat' | 'inference' | 'agents'>('chat')
  const openChat = useCallback(() => setView('chat'), [])
  const [runtimeConnected, setRuntimeConnected] = useState(false)
  const [runtimeWorkspace, setRuntimeWorkspace] = useState<RuntimeWorkspace | null>(null)
  const [runtimeTools, setRuntimeTools] = useState<RuntimeTool[]>([])
  const [runtimeCliReviewers, setRuntimeCliReviewers] = useState<RuntimeCli[]>([])
  const [runtimeMissions, setRuntimeMissions] = useState<RuntimeMission[]>([])
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null)
  const [missionStatus, setMissionStatus] = useState<unknown>()
  const [missionReadiness, setMissionReadiness] = useState<RuntimeMissionReadiness | null>(null)
  const [runtimeOperation, setRuntimeOperation] = useState<RuntimeOperation | null>(null)
  const [runtimeResult, setRuntimeResult] = useState<unknown>()
  const [cliPatchArtifact, setCliPatchArtifact] = useState<RuntimeCliPatchArtifact | null>(null)
  const [runtimeError, setRuntimeError] = useState<string | null>(null)
  const runtimeGeneration = useRef(0)
  useTheme()
  useShortcuts(openChat)
  useCliRescan(hydrated)

  const refreshMissions = async () => {
    const api = window.parallax?.agentRuntime
    if (!api || !runtimeWorkspace || runtimeOperation) return
    setRuntimeOperation({ id: 'mission-list', label: 'Atualizando missões' })
    setRuntimeError(null)
    try {
      const result = await api.missions()
      if (!result.ok) throw new Error(result.error.message)
      const value = result.value as { missions?: unknown }
      const nextMissions = Array.isArray(value?.missions) ? value.missions as RuntimeMission[] : []
      setRuntimeMissions(nextMissions)
      if (selectedMissionId && !nextMissions.some(mission => mission.mission_id === selectedMissionId)) {
        setSelectedMissionId(null)
        setMissionStatus(undefined)
      } else if (selectedMissionId) {
        const detail = await api.missionStatus(selectedMissionId)
        if (!detail.ok) throw new Error(detail.error.message)
        const detailValue = detail.value as { state?: { loop_state?: { job_id?: unknown }; job_state?: { job_id?: unknown } } }
        const jobId = detailValue?.state?.loop_state?.job_id ?? detailValue?.state?.job_state?.job_id
        if (typeof jobId === 'string') {
          const job = await api.missionJobStatus(selectedMissionId, jobId)
          if (!job.ok) throw new Error(job.error.message)
          setMissionStatus({ mission: detail.value, job: job.value })
        } else setMissionStatus({ mission: detail.value })
      }
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível atualizar as missões.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  const openMission = async (missionId: string) => {
    const api = window.parallax?.agentRuntime
    if (!api || runtimeOperation) return
    setSelectedMissionId(missionId)
    setMissionStatus(undefined)
    setRuntimeOperation({ id: `mission-${missionId}`, label: 'Carregando missão' })
    setRuntimeError(null)
    try {
      const result = await api.missionStatus(missionId)
      if (!result.ok) throw new Error(result.error.message)
      const value = result.value as { state?: { loop_state?: { job_id?: unknown }; job_state?: { job_id?: unknown } } }
      const jobId = value?.state?.loop_state?.job_id ?? value?.state?.job_state?.job_id
      if (typeof jobId === 'string') {
        const job = await api.missionJobStatus(missionId, jobId)
        if (!job.ok) throw new Error(job.error.message)
        setMissionStatus({ mission: result.value, job: job.value })
      } else {
        setMissionStatus({ mission: result.value })
      }
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível carregar a missão.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  const controlMission = async (action: 'pause' | 'cancel' | 'resume', jobId: string) => {
    const api = window.parallax?.agentRuntime
    if (!api || !selectedMissionId || runtimeOperation) return
    if (action === 'cancel' && !window.confirm('Cancelar esta missão? A execução atual será interrompida e não poderá ser retomada.')) return
    setRuntimeOperation({ id: `mission-${action}-${jobId}`, label: action === 'pause' ? 'Pausando missão' : action === 'resume' ? 'Retomando missão' : 'Cancelando missão' })
    setRuntimeError(null)
    try {
      const result = action === 'resume' ? await api.resumeMission(selectedMissionId, jobId) : await api.controlMission(action, jobId)
      if (!result.ok) throw new Error(result.error.message)
      if (action === 'resume' && (result.value as {status?:string} | undefined)?.status === 'owner_declined') return
      const mission = await api.missionStatus(selectedMissionId)
      if (!mission.ok) throw new Error(mission.error.message)
      const value = mission.value as { state?: { loop_state?: { job_id?: unknown }; job_state?: { job_id?: unknown } } }
      const nextJobId = value?.state?.loop_state?.job_id ?? value?.state?.job_state?.job_id
      if (typeof nextJobId === 'string') {
        const job = await api.missionJobStatus(selectedMissionId, nextJobId)
        if (!job.ok) throw new Error(job.error.message)
        setMissionStatus({ mission: mission.value, job: job.value })
      } else setMissionStatus({ mission: mission.value })
      const refreshed = await api.missions()
      if (!refreshed.ok) throw new Error(refreshed.error.message)
      const refreshedValue = refreshed.value as { missions?: unknown }
      setRuntimeMissions(Array.isArray(refreshedValue?.missions) ? refreshedValue.missions as RuntimeMission[] : [])
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível controlar a missão.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  useEffect(() => {
    if (!hydrated) return
    let active = true
    const refreshRuntime = async () => {
      const generation = ++runtimeGeneration.current
      const api = window.parallax?.agentRuntime
      if (!api) {
        if (active) {
          setRuntimeConnected(false)
          setRuntimeWorkspace(null)
          setMissionReadiness(null)
        }
        return
      }
      try {
        const status = await api.status()
        const tools = status.connected ? await api.tools() : []
        if (!active) return
        setRuntimeConnected(status.connected)
        setRuntimeWorkspace(status.workspace)
        setRuntimeTools(tools)
        if (status.workspace) {
          const readiness = await api.missionReadiness()
          if (!active || generation !== runtimeGeneration.current) return
          setMissionReadiness(readiness.projectId === status.workspace.projectId ? readiness : null)
          const missions = await api.missions()
          if (active && missions.ok) {
            const value = missions.value as { missions?: unknown }
            setRuntimeMissions(Array.isArray(value?.missions) ? value.missions as RuntimeMission[] : [])
          }
        } else {
          setRuntimeMissions([])
          setSelectedMissionId(null)
          setMissionStatus(undefined)
          setMissionReadiness(null)
        }
      } catch (error) {
        if (!active) return
        setRuntimeConnected(false)
        setMissionReadiness(null)
        setRuntimeError(error instanceof Error ? error.message : 'O runtime de agentes não respondeu.')
      }
    }
    void refreshRuntime()
    return () => { active = false }
  }, [hydrated])

  const selectRuntimeWorkspace = async () => {
    const api = window.parallax?.agentRuntime
    if (!api || runtimeOperation) return
    const generation = ++runtimeGeneration.current
    setRuntimeError(null)
    try {
      const workspace = await api.selectWorkspace()
      if (!workspace) return
      if (generation !== runtimeGeneration.current) return
      setRuntimeWorkspace(workspace)
      setMissionReadiness(null)
      setRuntimeTools(await api.tools())
      try {
        const cliList = await window.parallax?.cliAgents?.scan()
        setRuntimeCliReviewers((cliList ?? []).filter((cli) => cli.usable).map((cli) => ({id: cli.id, name: cli.name, version: cli.version, usable: cli.usable, reason: cli.reason})))
      } catch {
        setRuntimeCliReviewers([])
        setRuntimeError('Workspace autorizado; não foi possível descobrir CLIs locais. Atualize a lista de CLIs e tente novamente.')
      }
      const readiness = await api.missionReadiness()
      if (generation === runtimeGeneration.current && readiness.projectId === workspace.projectId) setMissionReadiness(readiness)
      setRuntimeMissions([])
      setSelectedMissionId(null)
      setMissionStatus(undefined)
      setRuntimeResult(undefined)
      const missions = await api.missions()
      if (!missions.ok) throw new Error(missions.error.message)
      const value = missions.value as { missions?: unknown }
      setRuntimeMissions(Array.isArray(value?.missions) ? value.missions as RuntimeMission[] : [])
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível autorizar esse workspace.')
    }
  }

  const callRuntimeTool = async (name: string, args: Record<string, unknown>) => {
    const api = window.parallax?.agentRuntime
    if (!api || !runtimeWorkspace || runtimeOperation) return
    const operation = { id: `${Date.now()}`, label: name }
    setRuntimeOperation(operation)
    setRuntimeError(null)
    setRuntimeResult(undefined)
    try {
      const linkedArgs=name==='patch_validate_approve'
        ? linkPreparedCliPatchApproval(args,runtimeWorkspace.path,cliPatchArtifact)
        : args
      const result = await api.callTool(name, linkedArgs)
      if (result.ok) setRuntimeResult(result.value)
      else setRuntimeError(result.error.message)
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'A ferramenta não concluiu a operação.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  const startCliReview = async ({cliId, goal, prompt, mode = 'review'}: {cliId: string; goal: string; prompt: string; mode?: 'review' | 'patch'}) => {
    const api = window.parallax?.agentRuntime
    const workspace = runtimeWorkspace
    if (!api || !workspace || runtimeOperation) return
    const missionId = `cli-${mode}-${crypto.randomUUID()}`
    setRuntimeOperation({id: missionId, label: mode === 'review' ? 'Aguardando autorização para revisão CLI' : 'Aguardando autorização para proposta de patch CLI'})
    setRuntimeError(null)
    setRuntimeResult(undefined)
    try {
      const result = await api.callTool(mode === 'review' ? 'cli_mission_review_start' : 'cli_mission_patch_start', {
        project_id: workspace.projectId,
        mission_id: missionId,
        goal,
        prompt,
        cli_id: cliId,
        acceptance_criteria: [mode === 'review' ? 'A CLI deve revisar somente as evidências fornecidas e informar achados verificáveis.' : 'A CLI deve retornar somente um diff unificado proposto, sem alegar execução de testes.'],
      })
      if (!result.ok) throw new Error(result.error.message)
      setRuntimeResult(result.value)
      const job = result.value as {job_id?: unknown; status?: unknown}
      if (job.status === 'owner_declined') return
      if (job.job_id && typeof job.job_id === 'string') {
        setSelectedMissionId(missionId)
        const mission = await api.missionStatus(missionId)
        if (mission.ok) {
          const detail = mission.value as {state?: {loop_state?: {job_id?: unknown}; job_state?: {job_id?: unknown}}}
          const jobId = detail.state?.loop_state?.job_id ?? detail.state?.job_state?.job_id ?? job.job_id
          const status = typeof jobId === 'string' ? await api.missionJobStatus(missionId, jobId) : undefined
          setMissionStatus({mission: mission.value, ...(status?.ok ? {job: status.value} : {})})
        }
        const missions = await api.missions()
        if (missions.ok) {
          const value = missions.value as {missions?: unknown}
          setRuntimeMissions(Array.isArray(value.missions) ? value.missions as RuntimeMission[] : [])
        }
      }
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível iniciar a missão CLI.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  const refreshCliReviewers = async () => {
    const cliApi=window.parallax?.cliAgents
    if(!cliApi||runtimeOperation) return
    setRuntimeOperation({id:'cli-scan',label:'Atualizando CLIs locais'})
    try {
      const cliList=await cliApi.scan(true)
      setRuntimeCliReviewers(cliList.filter(cli=>cli.usable).map(cli=>({id:cli.id,name:cli.name,version:cli.version,usable:cli.usable,reason:cli.reason})))
    } catch(error) {
      setRuntimeError(error instanceof Error?error.message:'Não foi possível atualizar as CLIs locais.')
    } finally {setRuntimeOperation(null)}
  }

  const readCliPatchProposal = async (missionId: string) => {
    const api = window.parallax?.agentRuntime
    const workspace = runtimeWorkspace
    if (!api || !workspace || runtimeOperation || !missionId.startsWith('cli-patch-')) return
    setRuntimeOperation({id: missionId, label: 'Lendo diff proposto pela CLI'})
    setRuntimeError(null)
    try {
      const result = await api.callTool('cli_mission_patch_read', {project_id: workspace.projectId, mission_id: missionId, task_id: 'cli-patch'})
      if (!result.ok) throw new Error(result.error.message)
      const artifact = result.value as {project_id?:unknown;mission_id?:unknown;task_id?:unknown;content?:unknown;author_cli_id?:unknown;sha256?:unknown;chars?:unknown}
      if (artifact?.project_id!==workspace.projectId||artifact.mission_id!==missionId||artifact.task_id!=='cli-patch'||typeof artifact.content!=='string'||artifact.content.length>64_000
          ||typeof artifact.author_cli_id!=='string'||typeof artifact.sha256!=='string'||!/^[a-f0-9]{64}$/.test(artifact.sha256)||artifact.chars!==artifact.content.length) throw new Error('O runtime não vinculou o diff completo à missão e à CLI autora.')
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(artifact.content))
      const digest=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('')
      if(digest!==artifact.sha256) throw new Error('O diff retornado não confere com o SHA-256 da missão.')
      const preparedResult=await api.callTool('cli_patch_prepare',{project_id:workspace.projectId,mission_id:missionId,source_sha256:digest})
      if(!preparedResult.ok) throw new Error(preparedResult.error.message)
      const prepared=preparedResult.value as {status?:unknown;project_id?:unknown;mission_id?:unknown;patch_sha256?:unknown;base_head?:unknown;files?:unknown}
      if(prepared?.status!=='prepared_for_review'||prepared.project_id!==workspace.projectId||prepared.mission_id!==missionId||prepared.patch_sha256!==digest
          ||typeof prepared.base_head!=='string'||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(prepared.base_head)
          ||!Array.isArray(prepared.files)||prepared.files.length===0||prepared.files.length>128) throw new Error('O preparador local não vinculou os arquivos à proposta e ao projeto selecionado.')
      const preparedFiles=prepared.files.map((item)=>{
        if(!item||typeof item!=='object'||Array.isArray(item)) throw new Error('A prévia local da proposta é inválida.')
        const file=item as Record<string,unknown>
        if(typeof file.path!=='string'||!['create','update','delete'].includes(String(file.operation))
            ||(file.base_sha256!==null&&typeof file.base_sha256!=='string')||(file.proposed_sha256!==null&&typeof file.proposed_sha256!=='string')
            ||typeof file.proposed_chars!=='number'||!Number.isSafeInteger(file.proposed_chars)||file.proposed_chars<0) throw new Error('A prévia local da proposta contém metadados inválidos.')
        return {path:file.path,operation:file.operation as 'create'|'update'|'delete',base_sha256:file.base_sha256 as string|null,
          proposed_sha256:file.proposed_sha256 as string|null,proposed_chars:file.proposed_chars}
      })
      setCliPatchArtifact({missionId,authorCliId:artifact.author_cli_id,content:artifact.content,sha256:digest,preparedHead:prepared.base_head,preparedFiles})
      setRuntimeResult(result.value)
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível ler o diff proposto pela CLI.')
    } finally { setRuntimeOperation(null) }
  }

  const auditCliPatch = async (artifact: RuntimeCliPatchArtifact, reviewerCliId: string) => {
    if (reviewerCliId === artifact.authorCliId) {
      setRuntimeError('A auditoria precisa usar uma CLI diferente da autora do diff.')
      return
    }
    const api=window.parallax?.agentRuntime
    const workspace=runtimeWorkspace
    if(!api||!workspace||runtimeOperation)return
    const missionId=`cli-audit-${crypto.randomUUID()}`
    setRuntimeOperation({id:missionId,label:'Aguardando autorização para auditoria independente do patch'})
    setRuntimeError(null);setRuntimeResult(undefined)
    try {
      const result=await api.callTool('cli_mission_patch_audit_start',{project_id:workspace.projectId,mission_id:missionId,
        source_mission_id:artifact.missionId,source_sha256:artifact.sha256,goal:`Auditoria independente do patch da missão ${artifact.missionId}`,cli_id:reviewerCliId})
      if(!result.ok)throw new Error(result.error.message)
      setRuntimeResult(result.value);setSelectedMissionId(missionId)
      const missions=await api.missions()
      if(missions.ok){const value=missions.value as {missions?:unknown};setRuntimeMissions(Array.isArray(value.missions)?value.missions as RuntimeMission[]:[])}
    } catch(error) {setRuntimeError(error instanceof Error?error.message:'Não foi possível iniciar a auditoria independente do diff.')}
    finally {setRuntimeOperation(null)}
  }

  const checkMissionReadiness = async () => {
    const api = window.parallax?.agentRuntime
    if (!api || !runtimeWorkspace || runtimeOperation) return
    const generation = runtimeGeneration.current
    const projectId = runtimeWorkspace.projectId
    setRuntimeOperation({id: 'mission-readiness', label: 'Verificando prontidão'})
    setRuntimeError(null)
    try {
      const readiness = await api.missionReadiness()
      if (generation === runtimeGeneration.current && readiness.projectId === projectId) setMissionReadiness(readiness)
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível verificar a prontidão para missões.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  // ?demo=compare or ?demo=group opens a ready-made demo (used for screenshots and the web version).
  useEffect(() => {
    if (!hydrated || demoStarted) return
    const demo = params.get('demo')
    if (demo === 'compare' || demo === 'group') {
      demoStarted = true
      if (params.has('nosidebar') && useStore.getState().sidebarOpen) useStore.getState().toggleSidebar()
      startDemo(demo)
    }
  }, [hydrated])

  if (!hydrated) {
    return (
      <div className="flex h-full items-center justify-center">
        <Logo className="size-12 animate-pulse" />
      </div>
    )
  }

  return (
    <div className="relative flex h-full">
      <Sidebar onOpenChat={openChat} onOpenInference={() => setView('inference')} inferenceActive={view === 'inference'}
        onOpenAgents={() => setView('agents')} agentsActive={view === 'agents'} />
      {view === 'inference' ? <InferencePanel /> : view === 'agents' ? (
        <AgentWorkspace missions={<Dz23Missions />} runtime={
          <AgentRuntimePanel
            connected={runtimeConnected}
            workspace={runtimeWorkspace}
            tools={runtimeTools}
            missions={runtimeMissions}
            selectedMissionId={selectedMissionId}
            missionStatus={missionStatus}
            missionReadiness={missionReadiness}
            cliReviewers={runtimeCliReviewers}
            cliPatchArtifact={cliPatchArtifact}
            operation={runtimeOperation}
            result={runtimeResult}
            onSaveResult={async (content, kind) => {
              const api = window.parallax?.providerBridge
              if (!api) throw new Error('Gateway desktop indisponível.')
              await saveProviderResult((method, ...args) => api.call(method, ...args), content, selectedMissionId, kind)
            }}
            error={runtimeError}
            onSelectWorkspace={() => void selectRuntimeWorkspace()}
            onCallTool={(name, args) => void callRuntimeTool(name, args)}
            onRefreshMissions={() => void refreshMissions()}
            onSelectMission={(missionId) => void openMission(missionId)}
            onResumeMission={(jobId) => void controlMission('resume', jobId)}
            onPauseMission={(jobId) => void controlMission('pause', jobId)}
            onCancelMission={(jobId) => void controlMission('cancel', jobId)}
            onCheckMissionReadiness={() => void checkMissionReadiness()}
            onStartCliReview={(input) => void startCliReview(input)}
            onReadCliPatch={(missionId) => void readCliPatchProposal(missionId)}
            onAuditCliPatch={auditCliPatch}
            onRefreshCliReviewers={() => void refreshCliReviewers()}
          />
        } />
      ) : <Workspace />}
      <SettingsDialog />
      <CompareDialog />
      <NewCompareDialog />
      <ChatGPTWelcome />
    </div>
  )
}
