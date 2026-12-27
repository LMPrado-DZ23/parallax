import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerAgentRuntimeMissionIpc, type AgentRuntimeMissionReadiness } from './agent-runtime-ipc'
import { createAgentRuntimeHost } from './agent-runtime-host'

const roots: string[] = []
async function tempRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'parallax-agent-ipc-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  // Windows may briefly retain handles after the runtime store closes.
  await Promise.all(roots.splice(0).map(root => rm(root, {
    recursive: true, force: true, maxRetries: 10, retryDelay: 100,
  })))
})

describe('agent runtime mission IPC handlers', () => {
  it('blocks readiness before workspace authorization without consulting execution dependencies', async () => {
    const handlers = new Map<string, (...args: any[]) => unknown>()
    const getMissionReadiness = vi.fn(() => { throw new Error('readiness must not run without a workspace') })
    registerAgentRuntimeMissionIpc((channel, handler) => handlers.set(channel, handler), {
      getHost: () => null,
      getWorkspace: () => null,
      grantId: 'missing',
      acquire: () => { throw new Error('readiness must not acquire the execution lock') },
      release: () => {},
      confirmMissionControl: async () => { throw new Error('confirmation must not run without a selected workspace') },
      getMissionReadiness,
    })
    expect(handlers.get('agent-runtime:mission-readiness')!()).toMatchObject({
      ready: false,
      checks: [expect.objectContaining({id: 'workspace', status: 'blocked'})],
    })
    expect(getMissionReadiness).not.toHaveBeenCalled()
  })

  it('does not dispatch control after the workspace changes during consent', async () => {
    const handlers = new Map<string, (...args: any[]) => unknown>()
    const executeTool = vi.fn()
    const host = {executeTool, listTools: () => []}
    let workspace = {path: 'C:/first', displayName: 'First', projectId: 'project-first'}
    registerAgentRuntimeMissionIpc((channel, handler) => handlers.set(channel, handler), {
      getHost: () => host, getWorkspace: () => workspace, grantId: 'selected',
      acquire: () => {}, release: () => {},
      confirmMissionControl: async () => {
        workspace = {path: 'C:/second', displayName: 'Second', projectId: 'project-second'}
        return true
      },
      getMissionReadiness: () => ({ready: false, checks: []}),
    })
    await expect(handlers.get('agent-runtime:mission-control')!(null, 'cancel', 'job-123')).rejects.toThrow(/workspace ou runtime mudou/)
    expect(executeTool).not.toHaveBeenCalled()
  })

  it('rejects a mutated workspace or replaced host after confirmation', async () => {
    for (const change of ['workspace', 'host'] as const) {
      const handlers = new Map<string, (...args: any[]) => unknown>()
      const executeTool = vi.fn()
      let host = {executeTool, listTools: () => []}
      const workspace = {path: 'C:/first', displayName: 'First', projectId: 'project-first'}
      registerAgentRuntimeMissionIpc((channel, handler) => handlers.set(channel, handler), {
        getHost: () => host, getWorkspace: () => workspace, grantId: 'selected',
        acquire: () => {}, release: () => {},
        confirmMissionControl: async () => {
          if (change === 'workspace') workspace.path = 'C:/second'
          else host = {executeTool, listTools: () => []}
          return true
        },
        getMissionReadiness: () => ({ready: false, checks: []}),
      })
      await expect(handlers.get('agent-runtime:mission-control')!(null, 'pause', 'job-123')).rejects.toThrow(/workspace ou runtime mudou/)
      expect(executeTool).not.toHaveBeenCalled()
    }
  })

  it('resumes only the selected paused job after consent and a fresh status check', async () => {
    const handlers = new Map<string, (...args: any[]) => unknown>()
    const executeTool = vi.fn(async () => ({ok:true,value:{job_id:'job-123',project_id:'project-first',mission_id:'mission-1',status:'paused',persisted:false}}))
    const resume = vi.fn(async () => ({ok:true,value:{job_id:'job-new',status:'resumed'}}))
    const host = {executeTool, executeConsentedMissionResume:resume, listTools:()=>[]}
    const workspace = {path:'C:/first',displayName:'First',projectId:'project-first'}
    const confirm = vi.fn(async()=>true)
    registerAgentRuntimeMissionIpc((channel, handler)=>handlers.set(channel,handler),{
      getHost:()=>host,getWorkspace:()=>workspace,grantId:'selected',acquire:()=>{},release:()=>{},
      confirmMissionControl:async()=>false,confirmMissionResume:confirm,getMissionReadiness:()=>({ready:false,checks:[]}),
    })
    const handler=handlers.get('agent-runtime:mission-resume')!
    await expect(handler(null,'mission-1','job-123')).resolves.toMatchObject({ok:true,value:{status:'resumed'}})
    expect(executeTool).toHaveBeenCalledTimes(2)
    expect(executeTool).toHaveBeenCalledWith('mission_status_job',{project_id:'project-first',mission_id:'mission-1',job_id:'job-123'},'selected')
    expect(resume).toHaveBeenCalledExactlyOnceWith({job_id:'job-123'},'selected')
    resume.mockClear()
    confirm.mockResolvedValue(false)
    await expect(handler(null,'mission-1','job-123')).resolves.toMatchObject({ok:true,value:{status:'owner_declined'}})
    expect(resume).not.toHaveBeenCalled()
    confirm.mockImplementation(async()=>{executeTool.mockResolvedValue({ok:true,value:{job_id:'job-123',project_id:'project-first',mission_id:'mission-1',status:'cancelled',persisted:false}});return true})
    await expect(handler(null,'mission-1','job-123')).rejects.toThrow(/nao esta pausada|n\u00e3o est\u00e1 pausada/)
    expect(resume).not.toHaveBeenCalled()
    confirm.mockClear()
    executeTool.mockResolvedValue({ok:true,value:{job_id:'job-123',project_id:'project-first',mission_id:'mission-1',status:'paused',persisted:true}})
    await expect(handler(null,'mission-1','job-123')).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('binds calls to the selected project, validates identifiers, and keeps billable controls unavailable', async () => {
    const workspacePath = await tempRoot()
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      grants: { selected: {
        scopes: ['memory:read', 'memory:write', 'mission:control'],
        projectIds: ['parallax_selected'],
        workspaceRoots: [workspacePath],
        tools: ['mission_list', 'mission_status', 'mission_status_job', 'mission_pause', 'mission_cancel'],
      } },
    })
    const handlers = new Map<string, (...args: any[]) => unknown>()
    let busy = false
    const confirmMissionControl = vi.fn(async () => true)
    try {
      await host.init()
      await host.initializeProject('selected', { project_id: 'parallax_selected', workspace: workspacePath, repository: workspacePath })
      registerAgentRuntimeMissionIpc((channel, handler) => handlers.set(channel, handler), {
        getHost: () => host,
        getWorkspace: () => ({ path: workspacePath, displayName: 'Selected', projectId: 'parallax_selected' }),
        grantId: 'selected',
        acquire: () => { if (busy) throw new Error('busy'); busy = true },
        release: () => { busy = false },
        confirmMissionControl,
        getMissionReadiness: () => ({ready: false, checks: [
          {id: 'acp_executor', status: 'blocked', detail: 'ACP executor is not configured.'},
          {id: 'process_isolation', status: 'blocked', detail: 'Process isolation is not verified.'},
          {id: 'cost_bound', status: 'blocked', detail: 'No finite cost bound is configured.'},
          {id: 'dispatch_permission', status: 'blocked', detail: 'Mission dispatch is not authorized.'},
        ]}),
      })
      const readiness = await handlers.get('agent-runtime:mission-readiness')!() as AgentRuntimeMissionReadiness
      expect(readiness.ready).toBe(false)
      expect(readiness.projectId).toBe('parallax_selected')
      expect(readiness.checks).toEqual(expect.arrayContaining([
        expect.objectContaining({id: 'acp_executor', status: 'blocked'}),
        expect.objectContaining({id: 'process_isolation', status: 'blocked'}),
        expect.objectContaining({id: 'cost_bound', status: 'blocked'}),
        expect.objectContaining({id: 'dispatch_permission', status: 'blocked'}),
      ]))
      const missions = await handlers.get('agent-runtime:missions')!()
      expect(missions).toMatchObject({ ok: true, value: { missions: [], total: 0 } })
      await expect(handlers.get('agent-runtime:mission-status')!(null, '../outside')).rejects.toThrow('ID de missão inválido')
      await expect(handlers.get('agent-runtime:mission-job-status')!(null, 'mission-1', 'bad-id')).rejects.toThrow('ID de missão ou execução inválido')
      await expect(handlers.get('agent-runtime:mission-control')!(null, 'start', 'job-123')).rejects.toThrow('Ação de missão não autorizada')
      const foreignJob = await handlers.get('agent-runtime:mission-job-status')!(null, 'mission-1', 'job-123')
      expect(foreignJob).toMatchObject({ ok: false, error: { code: 'job_not_found' } })
      const unavailableJob = await handlers.get('agent-runtime:mission-control')!(null, 'cancel', 'job-123')
      expect(unavailableJob).toMatchObject({ ok: false, error: { code: 'job_not_found' } })
      expect(confirmMissionControl).toHaveBeenCalledWith('cancel', {
        path: workspacePath, displayName: 'Selected', projectId: 'parallax_selected',
      }, 'job-123')
      confirmMissionControl.mockResolvedValue(false)
      const declinedPause = await handlers.get('agent-runtime:mission-control')!(null, 'pause', 'job-123')
      expect(declinedPause).toEqual({ ok: true, value: { job_id: 'job-123', status: 'owner_declined', pause_requested: false } })
      expect(handlers.has('agent-runtime:mission-start')).toBe(false)
      expect(handlers.has('agent-runtime:mission-resume')).toBe(true)
      busy = true
      await expect(handlers.get('agent-runtime:missions')!()).rejects.toThrow('busy')
      busy = false
    } finally {
      await host.shutdown()
    }
  }, 60_000)
})
