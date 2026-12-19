import path from 'node:path'
import { config, createMemoryStore, Router, createMcpHandler, createDefaultProviderAdapter, TOOL_POLICIES, toolEnabled } from './agent-runtime-entry.js'
import type { AcpDagExecutor } from './agent-runtime-entry.js'

type Grant = { scopes: string[]; projectIds?: string[]; workspaceRoots?: string[]; tools?: string[] }
type Options = { userData: string; grants?: Record<string, Grant>; providerAdapter?: any; acpExecutor?: AcpDagExecutor }

/** Main-process only. Grants are supplied by trusted composition, never by renderer/callers. */
export function createAgentRuntimeHost(options: Options) {
  let handler: any
  let runtimeRouter: any
  let memory: any
  let runtimeConfig: any
  let closed = false
  const grants = options.grants ?? {}
  const providerAdapter = options.providerAdapter ?? createDefaultProviderAdapter({})
  const allowedRoots = [...new Set(Object.values(grants).flatMap(g => g.workspaceRoots ?? []).map(root => path.resolve(root)))]
  const allowedProjects = [...new Set(Object.values(grants).flatMap(g => g.projectIds ?? []))]
  const callable = (name: string, workspaceRoots = allowedRoots) => {
    const policy = TOOL_POLICIES[name]
    return Boolean(policy && !policy.billable && policy.enabled_by !== 'DZ23_SANDBOX_ENABLED'
      && toolEnabled(name, { workspaceRoots }))
  }
  return {
    async init() {
      if (closed) throw new Error('Host shut down')
      if (handler) return
      if (!options.userData) throw new Error('userData is required')
      // Empty provider configuration and explicit empty roots: no inherited secrets or implicit capabilities.
      const env = { DZ23_STATE_DIR: path.join(options.userData, 'parallax-agent-runtime'), DZ23_MEMORY_STORE: 'filesystem', DZ23_WORKSPACE_ROOTS: allowedRoots.join(','), DZ23_ALLOW_PAID: 'false', DZ23_ROTATION: (providerAdapter.rotation ?? []).join(',') }
      const cfg = config(env)
      runtimeConfig = cfg
      memory = await createMemoryStore(cfg)
      runtimeRouter = new Router(cfg, memory, { providerAdapter })
      handler = createMcpHandler(runtimeRouter, memory, options.acpExecutor ? {acpExecutor: options.acpExecutor} : {})
    },
    listTools() {
      if (!handler || closed) return []
      const permitted = new Set<string>()
      for (const grant of Object.values(grants)) {
        const context = {
          scopes: new Set(grant.scopes),
          projectIds: new Set(grant.projectIds ?? []),
          workspaceRoots: (grant.workspaceRoots ?? []).map(root => path.resolve(root)),
        }
        for (const tool of handler.listTools(context)) {
          if (callable(tool.name, context.workspaceRoots) && (!grant.tools || grant.tools.includes(tool.name))) permitted.add(tool.name)
        }
      }
      return handler.listTools({ scopes: new Set(Object.values(grants).flatMap(g => g.scopes)), projectIds: new Set(allowedProjects), workspaceRoots: allowedRoots })
        .filter((tool: { name: string }) => permitted.has(tool.name))
    },
    hasAcpExecutorInjection() { return !closed && typeof options.acpExecutor === 'function' },
    async executeTool(name: string, args: unknown, grantId: string) {
      if (!handler || closed) throw new Error('Host unavailable')
      const grant = grants[grantId]
      if (!grant) throw new Error('Tool is not authorized')
      const roots = (grant.workspaceRoots ?? []).map(root => path.resolve(root))
      if (!callable(name, roots) || (grant.tools && !grant.tools.includes(name))) throw new Error('Tool is not authorized')
      const projects = grant.projectIds ?? []
      return handler.executeTool(name, args, { scopes: new Set(grant.scopes), projectIds: new Set(projects), workspaceRoots: roots })
    },
    async initializeProject(grantId: string, fields: { project_id: string; workspace: string; repository: string }) {
      if (!handler || closed) throw new Error('Host unavailable')
      const grant = grants[grantId]
      if (!grant || !grant.scopes.includes('memory:write') || !grant.projectIds?.includes(fields.project_id)) {
        throw new Error('Project initialization is not authorized')
      }
      return handler.executeTool('project_init', fields, {
        scopes: new Set(grant.scopes),
        projectIds: new Set(grant.projectIds),
        workspaceRoots: (grant.workspaceRoots ?? []).map(root => path.resolve(root)),
      })
    },
    refreshProviderProfiles(profiles: unknown[]) {
      if (closed || !handler || typeof providerAdapter.replaceProfiles !== 'function') return false
      providerAdapter.replaceProfiles(profiles)
      const rotation = providerAdapter.rotation ?? []
      if (Array.isArray(runtimeConfig?.rotation)) runtimeConfig.rotation.splice(0, runtimeConfig.rotation.length, ...rotation)
      runtimeRouter?.discoveryCache?.clear()
      return true
    },
    async shutdown() { closed = true; handler = undefined; runtimeConfig = undefined; runtimeRouter = undefined; if (memory?.close) await memory.close(); memory = undefined }
  }
}
