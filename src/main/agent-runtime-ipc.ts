import type { AgentRuntimeCallResult, AgentRuntimeWorkspace } from '../shared/bridge'
import { verifySelectedAcpProfiles } from './acp-selected-profile-readiness'

type RuntimeHost = {
  executeTool(name: string, args: unknown, grantId: string): Promise<any>
  executeConsentedMissionResume?(args: {job_id:string}, grantId:string): Promise<any>
  listTools(): Array<{ name: string }>
}

export type AgentRuntimeMissionReadiness = {
  ready: boolean
  projectId?: string
  checks: Array<{ id: string; status: 'pass' | 'blocked'; detail: string }>
}

type Dependencies = {
  getHost(): RuntimeHost | null
  getWorkspace(): AgentRuntimeWorkspace | null
  grantId: string
  acquire(): void
  release(): void
  confirmMissionControl(action: 'pause' | 'cancel', workspace: AgentRuntimeWorkspace, jobId: string): Promise<boolean>
  confirmMissionResume?(workspace: AgentRuntimeWorkspace, jobId: string): Promise<boolean>
  getMissionReadiness(): AgentRuntimeMissionReadiness
  /** Supply the main-process ACP catalog. Never accept a verifier from IPC. */
  getAcpCatalog?(): Parameters<typeof verifySelectedAcpProfiles>[1]
}

type Register = (channel: string, handler: (...args: any[]) => unknown) => void

function callResult(result: any, fallback: string): AgentRuntimeCallResult {
  if (result?.ok === false) {
    const error = result.error as { code?: unknown; message?: unknown }
    return { ok: false, error: {
      ...(typeof error?.code === 'string' ? { code: error.code } : {}),
      message: typeof error?.message === 'string' ? error.message.slice(0, 1000) : fallback,
    } }
  }
  return { ok: true, value: result?.value }
}

function withRuntime<T>(deps: Dependencies, emptyMessage: string, run: (host: RuntimeHost, workspace: AgentRuntimeWorkspace) => Promise<T>): Promise<T> {
  return (async () => {
    let acquired = false
    try {
      deps.acquire()
      acquired = true
      const host = deps.getHost()
      const workspace = deps.getWorkspace()
      if (!host || !workspace) throw new Error(emptyMessage)
      return await run(host, workspace)
    } finally {
      if (acquired) deps.release()
    }
  })()
}

/** Mission IPC operations. The caller must register handlers through the trusted Electron IPC wrapper. */
export function registerAgentRuntimeMissionIpc(register: Register, deps: Dependencies) {
  register('dz23:acp-profiles:verify-selection', async (_event, selection: unknown) => {
    const host = deps.getHost()
    const workspace = deps.getWorkspace()
    const catalog = deps.getAcpCatalog?.()
    if (!host || !workspace || !catalog) {
      return {ready: false, checks: [], detail: 'Workspace ou catálogo ACP indisponível.'}
    }
    const result = await verifySelectedAcpProfiles(selection, catalog)
    if (deps.getHost() !== host || deps.getWorkspace() !== workspace) {
      return {ready: false, checks: [], detail: 'O workspace mudou durante a verificação.'}
    }
    return result
  })
  register('agent-runtime:mission-readiness', () => {
    const workspace = deps.getWorkspace()
    const host = deps.getHost()
    if (!host || !workspace) {
      return {
        ready: false,
        checks: [{id: 'workspace', status: 'blocked', detail: 'Selecione um workspace autorizado antes de preparar uma missão.'}],
      } satisfies AgentRuntimeMissionReadiness
    }
    return {...deps.getMissionReadiness(), projectId: workspace.projectId}
  })

  register('agent-runtime:missions', () => withRuntime(deps,
    'Selecione um workspace antes de consultar missões.', async (host, workspace) => {
      const result = await host.executeTool('mission_list', { project_id: workspace.projectId, limit: 100 }, deps.grantId)
      return callResult(result, 'Não foi possível listar as missões.')
    }))

  register('agent-runtime:mission-status', (_event, missionId: unknown) => withRuntime(deps,
    'Selecione um workspace antes de consultar uma missão.', async (host, workspace) => {
      if (typeof missionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(missionId)) throw new Error('ID de missão inválido.')
      const result = await host.executeTool('mission_status', {
        project_id: workspace.projectId, mission_id: missionId, events_limit: 40, include_outputs: false,
      }, deps.grantId)
      return callResult(result, 'Não foi possível abrir a missão.')
    }))

  register('agent-runtime:mission-job-status', (_event, missionId: unknown, jobId: unknown) => withRuntime(deps,
    'Selecione um workspace antes de consultar uma execução.', async (host, workspace) => {
      if (typeof missionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(missionId)
        || typeof jobId !== 'string' || !/^job-[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(jobId)) throw new Error('ID de missão ou execução inválido.')
      const result = await host.executeTool('mission_status_job', {
        project_id: workspace.projectId, mission_id: missionId, job_id: jobId,
      }, deps.grantId)
      return callResult(result, 'Não foi possível consultar a execução.')
    }))

  register('agent-runtime:mission-resume', (_event, missionId: unknown, jobId: unknown) => withRuntime(deps,
    'Selecione um workspace antes de retomar uma execução.', async (host, workspace) => {
      if (typeof missionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(missionId)
          || typeof jobId !== 'string' || !/^job-[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(jobId)) throw new Error('ID de missão ou execução inválido.')
      if (!host.executeConsentedMissionResume || !deps.confirmMissionResume) throw new Error('Retomada indisponível.')
      const projectId = workspace.projectId
      const path = workspace.path
      const recheck = () => {
        const current = deps.getWorkspace()
        if (deps.getHost() !== host || !current || current.projectId !== projectId || current.path !== path)
          throw new Error('O workspace ou runtime mudou durante a confirmação.')
      }
      const checkJob = async () => {
        const result = await host.executeTool('mission_status_job', {project_id:projectId, mission_id:missionId, job_id:jobId}, deps.grantId)
        if (!result?.ok || result.value?.job_id !== jobId || result.value?.project_id !== projectId
            || result.value?.mission_id !== missionId || result.value?.persisted === true || result.value?.status !== 'paused')
          throw new Error('A execução selecionada não está pausada ou não pertence à missão.')
        recheck()
      }
      await checkJob()
      if (!await deps.confirmMissionResume(workspace, jobId)) return {ok:true as const,value:{job_id:jobId,status:'owner_declined'}}
      recheck()
      await checkJob()
      recheck()
      return callResult(await host.executeConsentedMissionResume({job_id:jobId}, deps.grantId), 'Não foi possível retomar a execução.')
    }))

  register('agent-runtime:mission-control', (_event, action: unknown, jobId: unknown) => withRuntime(deps,
    'Selecione um workspace antes de controlar uma execução.', async (host, workspace) => {
      if (action !== 'pause' && action !== 'cancel') throw new Error('Ação de missão não autorizada.')
      if (typeof jobId !== 'string' || !/^job-[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(jobId)) throw new Error('ID de execução inválido.')
      const approvedProjectId = workspace.projectId
      const approvedPath = workspace.path
      const confirmed = await deps.confirmMissionControl(action, workspace, jobId)
      if (!confirmed) return { ok: true, value: {
        job_id: jobId,
        status: 'owner_declined',
        ...(action === 'pause' ? { pause_requested: false } : {}),
      } }
      const current = deps.getWorkspace()
      if (deps.getHost() !== host || !current || current.projectId !== approvedProjectId || current.path !== approvedPath) {
        throw new Error('O workspace ou runtime mudou durante a confirmacao. Nenhuma acao foi enviada.')
      }
      const result = await host.executeTool(action === 'pause' ? 'mission_pause' : 'mission_cancel', { job_id: jobId }, deps.grantId)
      return callResult(result, 'Não foi possível controlar a execução.')
    }))
}
