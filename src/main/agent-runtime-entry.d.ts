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
export type AcpDagExecutor = (input: {
  task: { id: string; title?: string; role?: string; task_type?: string; prompt: string; attempt_id: string; generation: number; plan_hash: string }
  job: { id: string; project_id: string; mission_id: string; nodes: Array<Record<string, unknown>> }
  signal: AbortSignal
}) => Promise<{ status: 'completed'; content: string; provider?: string; model?: string }>
export type CliDagExecutor = (input: {
  task: { id: string; role: string; cli_id: string; prompt: string; attempt_id: string; generation: number; plan_hash: string }
  job: { id: string; project_id: string; mission_id: string; nodes: Array<Record<string, unknown>> }
  signal: AbortSignal
}) => Promise<{ status: 'completed'; content: string; provider: 'cli'; model: string }>
export function createMcpHandler(router: Router, memory: any, options?: { acpExecutor?: AcpDagExecutor; cliExecutor?: CliDagExecutor; cliInventory?: () => Promise<Array<{id:string;name:string;installed:boolean;adapter_state:'adapter_present'|'not_detected'|'detected_but_unavailable';version:string|null;authentication_state:'not_checked';mission_execution_state:'not_run';supported_roles:Array<'reviewer'|'worker'>}>> }): any
export function createDefaultProviderAdapter(env?: Record<string, string>): any
export const TOOL_POLICIES: Record<string, RuntimeToolPolicy>
export function toolEnabled(name: string, cfg?: RuntimeConfig): boolean
export function parseProviderTarget(target: string, registry: Record<string, any>): any
export class ProviderError extends Error { constructor(options: { kind: string; provider?: string; model?: string; status?: number; detail?: string }); kind: string; retryable: boolean; provider: string; model: string }
export function toProviderError(error: unknown, target?: { name?: string; model?: string }): ProviderError
export function assertProviderAdapter(adapter: any): any
