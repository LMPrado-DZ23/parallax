import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

const projectId = /^parallax-[a-f0-9]{32}$/
const missionId = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const projectUri = /^parallax:\/\/project\/(parallax-[a-f0-9]{32})$/
const missionUri = /^parallax:\/\/mission\/(parallax-[a-f0-9]{32})\/([A-Za-z0-9][A-Za-z0-9._-]{0,119})$/

function unavailable(): never {
  throw new McpError(ErrorCode.InternalError, 'Parallax desktop runtime unavailable')
}

/** Read-only resources backed by the same desktop contracts as the mission tools. */
export function registerDz23Resources(server: McpServer, runtime: ParallaxRuntimeBridge): void {
  server.registerResource('registered-projects', 'parallax://projects', {
    mimeType: 'application/json', description: 'Projects registered in the desktop app.',
  }, async uri => {
    try {
      const result = await runtime.listProjects()
      const parsed = z.object({ projects: z.array(z.object({ project_id: z.string().regex(projectId) }).passthrough()).max(1000) }).parse(result)
      // Expose only identifiers and resource links, never local paths or credentials.
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({
        projects: parsed.projects.map(p => ({ project_id: p.project_id, uri: `parallax://project/${p.project_id}` })),
      }) }] }
    } catch { return unavailable() }
  })
  server.registerResource('project-missions', new ResourceTemplate('parallax://project/{project_id}', { list: undefined }), {
    mimeType: 'application/json', description: 'First page of mission summaries for a registered project. Use mission_list for subsequent pages.',
  }, async uri => {
    const match = projectUri.exec(uri.href)
    if (!match) throw new McpError(ErrorCode.InvalidParams, 'Invalid project resource URI')
    try {
      const result = await runtime.listMissions({ project_id: match[1], limit: 50 })
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(result) }] }
    } catch { return unavailable() }
  })
  server.registerResource('mission-status', new ResourceTemplate('parallax://mission/{project_id}/{mission_id}', { list: undefined }), {
    mimeType: 'application/json', description: 'Read bounded mission status without staged file contents.',
  }, async uri => {
    const match = missionUri.exec(uri.href)
    if (!match || !missionId.test(match[2])) throw new McpError(ErrorCode.InvalidParams, 'Invalid mission resource URI')
    try {
      const result = await runtime.missionStatus({ project_id: match[1], mission_id: match[2] })
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(result) }] }
    } catch { return unavailable() }
  })
}
