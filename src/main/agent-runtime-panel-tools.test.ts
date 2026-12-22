import { describe, expect, it, vi } from 'vitest'
import type { AgentRuntimeWorkspace } from '../shared/bridge'
import { callAgentRuntimePanelTool, isAgentRuntimePanelTool, visibleAgentRuntimePanelTools } from './agent-runtime-panel-tools'

const workspace: AgentRuntimeWorkspace = { path: 'C:\\project-a', displayName: 'Project A', projectId: 'project_a' }

describe('agent runtime generic panel tool policy', () => {
  it('shows only tools intended for direct panel calls', () => {
    const visible = visibleAgentRuntimePanelTools([
      { name: 'workspace_read' },
      { name: 'memory_checkpoint' },
      { name: 'mission_pause' },
      { name: 'mission_staged_proposals_discard' },
      { name: 'memory_erase_confirm' },
      { name: 'budget_system_reconcile_decide' },
    ])
    expect(visible.map((tool) => tool.name)).toEqual(['workspace_read', 'memory_checkpoint'])
    expect(isAgentRuntimePanelTool('mission_pause')).toBe(false)
    expect(isAgentRuntimePanelTool('mission_staged_proposals_discard')).toBe(false)
  })

  it('requires and respects owner confirmation for project-scoped mission leases', async () => {
    const executeTool = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ ok: true, value: { status: 'claimed' } }))
    const confirm = vi.fn(async () => true)
    const result = await callAgentRuntimePanelTool({
      host: { listTools: () => [], executeTool }, workspace, grantId: 'workspace-review',
      name: 'mission_claim', args: { project_id: 'other-project', mission_id: 'mission-1', identity: 'reviewer' }, confirm,
    })
    expect(confirm).toHaveBeenCalledWith('mission_claim', workspace, 'mission-1', 'reviewer')
    expect(executeTool).toHaveBeenCalledWith('mission_claim', { project_id: 'project_a', mission_id: 'mission-1', identity: 'reviewer' }, 'workspace-review')
    expect(result).toEqual({ ok: true, value: { status: 'claimed' } })
  })

  it('does not execute a lease action when the owner declines', async () => {
    const executeTool = vi.fn()
    const result = await callAgentRuntimePanelTool({
      host: { listTools: () => [], executeTool }, workspace, grantId: 'workspace-review',
      name: 'mission_release', args: { mission_id: 'mission-1' }, confirm: async () => false,
    })
    expect(executeTool).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, value: { status: 'owner_declined', project_id: 'project_a', mission_id: 'mission-1' } })
  })

  it('shows the optional release identity to the owner without forwarding the lease token to confirmation', async () => {
    const executeTool = vi.fn(async () => ({ ok: true, value: { status: 'released' } }))
    const confirm = vi.fn(async () => true)
    await callAgentRuntimePanelTool({
      host: { listTools: () => [], executeTool }, workspace, grantId: 'workspace-review',
      name: 'mission_release', args: { project_id: 'other-project', mission_id: 'mission-1', identity: 'auditor', token: 'secret-lease-token' }, confirm,
    })
    expect(confirm).toHaveBeenCalledWith('mission_release', workspace, 'mission-1', 'auditor')
    expect(executeTool).toHaveBeenCalledWith('mission_release', { project_id: 'project_a', mission_id: 'mission-1', identity: 'auditor', token: 'secret-lease-token' }, 'workspace-review')
    expect(JSON.stringify(confirm.mock.calls)).not.toContain('secret-lease-token')
  })

  it('rejects malformed claim identities before requesting owner confirmation', async () => {
    const confirm = vi.fn(async () => true)
    const host = { listTools: () => [], executeTool: vi.fn() }
    for (const identity of [undefined, 7, '', '   ', 'x'.repeat(129)]) {
      await expect(callAgentRuntimePanelTool({
        host, workspace, grantId: 'workspace-review', name: 'mission_claim',
        args: { mission_id: 'mission-1', ...(identity === undefined ? {} : { identity }) }, confirm,
      })).rejects.toThrow('Identidade da reserva inválida.')
    }
    expect(confirm).not.toHaveBeenCalled()
    expect(host.executeTool).not.toHaveBeenCalled()
  })

  it('rejects high-impact tools from the generic panel so their guarded paths remain authoritative', async () => {
    const executeTool = vi.fn()
    await expect(callAgentRuntimePanelTool({
      host: { listTools: () => [], executeTool }, workspace, grantId: 'workspace-review',
      name: 'mission_staged_proposals_discard', args: { mission_id: 'mission-1' },
    })).rejects.toThrow('fluxo dedicado de confirmação')
    expect(executeTool).not.toHaveBeenCalled()
  })
})
