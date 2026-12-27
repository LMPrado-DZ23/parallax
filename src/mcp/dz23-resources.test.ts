import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerDz23Resources } from './dz23-resources'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

const project = 'parallax-' + 'a'.repeat(32)

async function connect() {
  const runtime = {
    listProjects: vi.fn(async () => ({ projects: [{ project_id: project, path: 'private' }] })),
    listMissions: vi.fn(async (): Promise<{ missions: unknown[]; total?: number; next_cursor?: string }> =>
      ({ missions: [{ project_id: project, mission_id: 'mission-1', status: 'paused', goal: '', next_action: '' }], total: 1 })),
    missionStatus: vi.fn(async (): Promise<{ project_id: string; mission_id: string; status: string; goal: string; next_action: string; job_receipts: unknown[]; job_receipts_truncated: boolean; proposal_digest: string | null; staged_proposals: unknown[]; counts: Record<string, unknown>; usage: Record<string, unknown> | null; active_reservations: Record<string, unknown> }> => ({ project_id: project, mission_id: 'mission-1', status: 'paused', goal: '', next_action: '',
      job_receipts: [], job_receipts_truncated: false, proposal_digest: null, staged_proposals: [], counts: {}, usage: {}, active_reservations: {} })),
  }
  const server = new McpServer({ name: 'test', version: '1.0.0' })
  registerDz23Resources(server, runtime as unknown as ParallaxRuntimeBridge)
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  return { client, runtime, close: async () => { await client.close(); await server.close() } }
}

describe('public DZ23 resources', () => {
  it('discovers templates and reads registered projects and mission state locally', async () => {
    const { client, runtime, close } = await connect()
    try {
      expect((await client.listResources()).resources.map(r => r.uri)).toContain('parallax://projects')
      expect((await client.listResourceTemplates()).resourceTemplates).toHaveLength(2)
      const projects = await client.readResource({ uri: 'parallax://projects' })
      expect(JSON.stringify(projects)).not.toContain('private')
      await client.readResource({ uri: `parallax://project/${project}` })
      expect(runtime.listMissions).toHaveBeenCalledWith({ project_id: project, limit: 50 })
      const status = await client.readResource({ uri: `parallax://mission/${project}/mission-1` })
      expect(JSON.stringify(status)).toContain('paused')
      expect(runtime.missionStatus).toHaveBeenCalledWith({ project_id: project, mission_id: 'mission-1' })
    } finally { await close() }
  })

  it('rejects invalid identifiers and reports runtime failures without leaking details', async () => {
    const { client, runtime, close } = await connect()
    try {
      await expect(client.readResource({ uri: 'parallax://mission/bad/mission-1' })).rejects.toThrow()
      expect(runtime.missionStatus).not.toHaveBeenCalled()
      runtime.missionStatus.mockRejectedValueOnce(new Error('private detail'))
      await expect(client.readResource({ uri: `parallax://mission/${project}/mission-1` })).rejects.toThrow('Parallax desktop runtime unavailable')
    } finally { await close() }
  })

  it('lists mission resources across runtime pages and registered projects', async () => {
    const { client, runtime, close } = await connect()
    const second = 'parallax-' + 'b'.repeat(32)
    runtime.listProjects.mockResolvedValueOnce({ projects: [{ project_id: second, path: 'private' }, { project_id: project, path: 'private' }] })
    runtime.listProjects.mockResolvedValue({ projects: [{ project_id: project, path: 'private' }, { project_id: second, path: 'private' }] })
    runtime.listMissions.mockResolvedValueOnce({ missions: [{ project_id: project, mission_id: 'first' }], next_cursor: '50' })
    runtime.listMissions.mockResolvedValueOnce({ missions: [{ project_id: project, mission_id: 'second' }] })
    runtime.listMissions.mockResolvedValueOnce({ missions: [{ project_id: second, mission_id: 'third' }] })
    try {
      const first = await client.listResources()
      expect(first.resources.map(r => r.uri)).toEqual(['parallax://projects', `parallax://mission/${project}/first`])
      const next = await client.listResources({ cursor: first.nextCursor })
      expect(next.resources[0].uri).toBe(`parallax://mission/${project}/second`)
      expect(runtime.listMissions).toHaveBeenCalledWith({ project_id: project, limit: 50, cursor: '50' })
      const last = await client.listResources({ cursor: next.nextCursor })
      expect(last.resources[0].uri).toBe(`parallax://mission/${second}/third`)
      expect(last.nextCursor).toBeUndefined()
      expect(JSON.stringify([first, next, last])).not.toContain('private')
    } finally { await close() }
  })

  it('rejects malformed cursors and invalid runtime pages without exposing details', async () => {
    const { client, runtime, close } = await connect()
    try {
      await expect(client.listResources({ cursor: '../bad' })).rejects.toThrow('Invalid resource cursor')
      expect(runtime.listMissions).not.toHaveBeenCalled()
      runtime.listMissions.mockResolvedValueOnce({ missions: [{ project_id: 'other', mission_id: 'bad' }] })
      await expect(client.listResources()).rejects.toThrow('Parallax desktop runtime unavailable')
    } finally { await close() }
  })

  it('rejects mismatched resource identities and strips unexpected fields', async () => {
    const { client, runtime, close } = await connect()
    try {
      const detail = await runtime.missionStatus()
      runtime.missionStatus.mockResolvedValueOnce({ ...detail, mission_id: 'other' })
      await expect(client.readResource({ uri: `parallax://mission/${project}/mission-1` })).rejects.toThrow('Parallax desktop runtime unavailable')
      runtime.missionStatus.mockResolvedValueOnce({ ...detail, ...{ private_debug: 'secret' } })
      const result = await client.readResource({ uri: `parallax://mission/${project}/mission-1` })
      expect(JSON.stringify(result)).not.toContain('secret')
      runtime.missionStatus.mockResolvedValueOnce({ ...detail, usage: null })
      const nullable = await client.readResource({ uri: `parallax://mission/${project}/mission-1` })
      expect(JSON.parse((nullable.contents[0] as { text: string }).text).usage).toBeNull()
      runtime.listMissions.mockResolvedValueOnce({ missions: [{ project_id: 'parallax-' + 'b'.repeat(32), mission_id: 'other', status: 'paused', goal: '', next_action: '' }], total: 1 })
      await expect(client.readResource({ uri: `parallax://project/${project}` })).rejects.toThrow('Parallax desktop runtime unavailable')
    } finally { await close() }
  })
})
