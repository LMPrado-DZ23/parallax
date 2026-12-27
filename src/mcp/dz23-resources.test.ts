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
    listMissions: vi.fn(async () => ({ missions: [{ mission_id: 'mission-1' }] })),
    missionStatus: vi.fn(async () => ({ status: 'paused' })),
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
})
