export type RuntimeConfig = {
  workspaceRoots?: string[]
  [key: string]: unknown
}

export type RuntimeToolPolicy = {
  billable: boolean
  enabled_by: string
  scopes: string[]
}

export function config(env?: Record<string, string>): RuntimeConfig
export function createMemoryStore(cfg: RuntimeConfig, options?: Record<string, unknown>): Promise<any>
export class Router {
  constructor(cfg: RuntimeConfig, memory: any, options?: Record<string, unknown>)
}
export function createMcpHandler(router: Router, memory: any): any
export function createDefaultProviderAdapter(env?: Record<string, string>): any
export const TOOL_POLICIES: Record<string, RuntimeToolPolicy>
export function toolEnabled(name: string, cfg?: RuntimeConfig): boolean
