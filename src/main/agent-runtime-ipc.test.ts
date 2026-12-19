import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { registerAgentRuntimeMissionIpc } from './agent-runtime-ipc'
import { createAgentRuntimeHost } from './agent-runtime-host'

const roots: string[] = []
async function tempRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'parallax-agent-ipc-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('agent runtime mission IPC handlers', () => {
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
    await host.init()
    await host.initializeProject('selected', { project_id: 'parallax_selected', workspace: workspacePath, repository: workspacePath })
    registerAgentRuntimeMissionIpc((channel, handler) => handlers.set(channel, handler), {
      getHost: () => host,
      getWorkspace: () => ({ path: workspacePath, displayName: 'Selected', projectId: 'parallax_selected' }),
      grantId: 'selected',
      acquire: () => { if (busy) throw new Error('busy'); busy = true },
      release: () => { busy = false },
    })
    try {
      const missions = await handlers.get('agent-runtime:missions')!()
      expect(missions).toMatchObject({ ok: true, value: { missions: [], total: 0 } })
      await expect(handlers.get('agent-runtime:mission-status')!(null, '../outside')).rejects.toThrow('ID de missão inválido')
      await expect(handlers.get('agent-runtime:mission-job-status')!(null, 'mission-1', 'bad-id')).rejects.toThrow('ID de missão ou execução inválido')
      await expect(handlers.get('agent-runtime:mission-control')!(null, 'start', 'job-123')).rejects.toThrow('Ação de missão não autorizada')
      const foreignJob = await handlers.get('agent-runtime:mission-job-status')!(null, 'mission-1', 'job-123')
      expect(foreignJob).toMatchObject({ ok: false, error: { code: 'job_not_found' } })
      const unavailableJob = await handlers.get('agent-runtime:mission-control')!(null, 'cancel', 'job-123')
      expect(unavailableJob).toMatchObject({ ok: false, error: { code: 'job_not_found' } })
      expect(handlers.has('agent-runtime:mission-start')).toBe(false)
      expect(handlers.has('agent-runtime:mission-resume')).toBe(false)
      busy = true
      await expect(handlers.get('agent-runtime:missions')!()).rejects.toThrow('busy')
      busy = false
    } finally {
      await host.shutdown()
    }
  })
})
