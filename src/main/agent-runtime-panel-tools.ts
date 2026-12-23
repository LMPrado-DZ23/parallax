import type { AgentRuntimeCallResult, AgentRuntimeWorkspace } from '../shared/bridge'

type RuntimeHost = {
  listTools(): Array<{ name: string }>
  executeTool(name: string, args: Record<string, unknown>, grantId: string): Promise<any>
}

const DIRECT_TOOL_NAMES = new Set([
  'workspace_read',
  'workspace_search',
  'git_readonly',
  'list_models',
  'discover_models',
  'routing_explain',
  'cost_estimate',
  'cli_inventory',
  'cli_mission_patch_read',
  'mission_list',
  'mission_status',
  'mission_status_job',
  'mission_claim',
  'mission_release',
  'mission_staged_proposals',
  'memory_erase_preview',
  'memory_checkpoint',
  'mission_task_reconciliation_preview',
  'mission_task_dlq_redrive_preview',
  'budget_reservations_list',
  'handoff_export',
  'playbook_get',
  'account_status',
])

const CONFIRMABLE_TOOLS = new Set(['mission_claim', 'mission_release'])

export function isAgentRuntimePanelTool(name: unknown): name is string {
  return typeof name === 'string' && DIRECT_TOOL_NAMES.has(name)
}

export function visibleAgentRuntimePanelTools<T extends { name: string }>(tools: readonly T[]): T[] {
  return tools.filter((tool) => isAgentRuntimePanelTool(tool.name))
}

export async function callAgentRuntimePanelTool(options: {
  host: RuntimeHost
  workspace: AgentRuntimeWorkspace
  grantId: string
  name: string
  args: Record<string, unknown>
  confirm?: (action: 'mission_claim' | 'mission_release', workspace: AgentRuntimeWorkspace, missionId: string, identity?: string) => Promise<boolean>
}): Promise<AgentRuntimeCallResult> {
  const { host, workspace, grantId, name, args } = options
  if (!isAgentRuntimePanelTool(name)) {
    throw new Error('Esta ferramenta exige o fluxo dedicado de confirmação e não pode ser chamada pelo painel genérico.')
  }

  const missionId = typeof args.mission_id === 'string' ? args.mission_id : ''
  if (CONFIRMABLE_TOOLS.has(name)) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(missionId)) throw new Error('ID de missão inválido.')
    if (!options.confirm) throw new Error('A confirmação do proprietário não está disponível.')
    const rawIdentity = args.identity
    if (name === 'mission_claim' && (typeof rawIdentity !== 'string' || !rawIdentity.trim() || rawIdentity.length > 128)) {
      throw new Error('Identidade da reserva inválida.')
    }
    if (name === 'mission_release' && rawIdentity !== undefined && (typeof rawIdentity !== 'string' || rawIdentity.length > 128)) {
      throw new Error('Identidade da liberação inválida.')
    }
    const identity = typeof rawIdentity === 'string' ? rawIdentity : undefined
    const approved = await options.confirm(name as 'mission_claim' | 'mission_release', workspace, missionId, identity)
    if (!approved) return { ok: true, value: { status: 'owner_declined', project_id: workspace.projectId, mission_id: missionId } }
  }

  const scopedArgs = CONFIRMABLE_TOOLS.has(name) || name === 'cli_mission_patch_read' ? { ...args, project_id: workspace.projectId } : args
  const result = await host.executeTool(name, scopedArgs, grantId)
  if (result?.ok === false) {
    const error = result.error as { code?: unknown; message?: unknown }
    return { ok: false, error: {
      ...(typeof error?.code === 'string' ? { code: error.code } : {}),
      message: typeof error?.message === 'string' ? error.message.slice(0, 1000) : 'A ferramenta retornou um erro.',
    } }
  }
  return { ok: true, value: result?.value }
}
