import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ErrorCode, McpError, ListResourcesRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

const projectId = /^parallax-[a-f0-9]{32}$/
const missionId = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const projectUri = /^parallax:\/\/project\/(parallax-[a-f0-9]{32})$/
const missionUri = /^parallax:\/\/mission\/(parallax-[a-f0-9]{32})\/([A-Za-z0-9][A-Za-z0-9._-]{0,119})$/

// The desktop bridge already limits these responses. Recheck identity at the MCP
// boundary so a mismatched runtime response cannot be returned under another URI.
const missionSummary = z.object({
  project_id: z.string().regex(projectId), mission_id: z.string().regex(missionId),
  status: z.string().max(80), goal: z.string().max(2000), next_action: z.string().max(2000),
  updated_at: z.string().max(64).optional(),
}).strip()
const missionDetail = missionSummary.extend({
  sequence: z.number().int().optional(),
  job_receipts: z.array(z.unknown()).max(33), job_receipts_truncated: z.boolean(),
  proposal_digest: z.string().nullable(), staged_proposals: z.array(z.unknown()).max(30),
  can_discard_staged_proposals: z.boolean().optional(),
  counts: z.record(z.string(), z.unknown()), usage: z.record(z.string(), z.unknown()).nullable(),
  active_reservations: z.record(z.string(), z.unknown()), provider_quota: z.unknown().optional(),
})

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
      const result = z.object({ missions: z.array(missionSummary).max(50), total: z.number().int().nonnegative(),
        next_cursor: z.string().regex(/^\d{1,16}$/).optional() }).parse(await runtime.listMissions({ project_id: match[1], limit: 50 }))
      if (result.missions.some(m => m.project_id !== match[1])) return unavailable()
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(result) }] }
    } catch { return unavailable() }
  })
  server.registerResource('mission-status', new ResourceTemplate('parallax://mission/{project_id}/{mission_id}', { list: undefined }), {
    mimeType: 'application/json', description: 'Read bounded mission status without staged file contents.',
  }, async uri => {
    const match = missionUri.exec(uri.href)
    if (!match || !missionId.test(match[2])) throw new McpError(ErrorCode.InvalidParams, 'Invalid mission resource URI')
    try {
      const result = missionDetail.parse(await runtime.missionStatus({ project_id: match[1], mission_id: match[2] }))
      if (result.project_id !== match[1] || result.mission_id !== match[2]) return unavailable()
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(result) }] }
    } catch { return unavailable() }
  })
  // Enumerate one registered project's mission page per request. The SDK's template
  // list callback does not receive the request cursor, so handle pagination here.
  server.server.setRequestHandler(ListResourcesRequestSchema, async ({ params }) => {
    let position = 0
    let cursor: string | undefined
    if (params?.cursor !== undefined) {
      const match = /^(\d{1,4}):(\d{1,16}|-)$/.exec(params.cursor)
      if (!match) throw new McpError(ErrorCode.InvalidParams, 'Invalid resource cursor')
      position = Number(match[1])
      cursor = match[2] === '-' ? undefined : match[2]
    }
    try {
      const projects = z.object({ projects: z.array(z.object({ project_id: z.string().regex(projectId) })).max(1000) })
        .parse(await runtime.listProjects()).projects.map(p => p.project_id).sort()
      if (new Set(projects).size !== projects.length) return unavailable()
      if (position > projects.length || (cursor !== undefined && position === projects.length)) {
        throw new McpError(ErrorCode.InvalidParams, 'Invalid resource cursor')
      }
      const resources = params?.cursor === undefined ? [{ uri: 'parallax://projects', name: 'registered-projects', mimeType: 'application/json' }] : []
      if (position === projects.length) return { resources }
      const project = projects[position]
      const page = z.object({
        missions: z.array(z.object({ project_id: z.literal(project), mission_id: z.string().regex(missionId) })).max(50),
        next_cursor: z.string().regex(/^\d{1,16}$/).optional(),
      }).parse(await runtime.listMissions({ project_id: project, limit: 50, ...(cursor ? { cursor } : {}) }))
      if (page.next_cursor !== undefined && page.next_cursor === cursor) return unavailable()
      resources.push(...page.missions.map(m => ({ uri: `parallax://mission/${project}/${m.mission_id}`,
        name: `${project}/${m.mission_id}`, mimeType: 'application/json' })))
      const next = page.next_cursor !== undefined ? `${position}:${page.next_cursor}`
        : position + 1 < projects.length ? `${position + 1}:-` : undefined
      return { resources, ...(next ? { nextCursor: next } : {}) }
    } catch (error) {
      if (error instanceof McpError && error.code === ErrorCode.InvalidParams) throw error
      return unavailable()
    }
  })
}
