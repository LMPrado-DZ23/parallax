import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAgentRuntimeHost } from './agent-runtime-host'
import { createAgentRuntimeProvider } from './agent-runtime-provider'

const roots: string[] = []
async function tempRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'parallax-agent-runtime-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('Agent runtime host', () => {
  it('does not inherit ambient provider configuration and keeps paid tools denied', async () => {
    const oldProviders = process.env.DZ23_PROVIDERS
    const oldSentinel = process.env.DZ23_SENTINEL_API_KEY
    process.env.DZ23_PROVIDERS = 'sentinel'
    process.env.DZ23_SENTINEL_API_KEY = 'synthetic-test-credential'
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      grants: { inventory: { scopes: ['admin:inventory'] } },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('provider_inventory')
      expect(names).not.toContain('delegate')
      expect(names).not.toContain('mission_start')
      expect(names).not.toContain('mission_resume')
      expect(names).not.toContain('verify_model')
      const inventory = await host.executeTool('provider_inventory', {}, 'inventory')
      expect(inventory.ok).toBe(true)
      expect(Array.isArray(inventory.value)).toBe(true)
      expect(inventory.value.some((item: { provider: string }) => item.provider === 'sentinel')).toBe(false)
      expect(inventory.value.every((item: { credential_configured: boolean; enabled: boolean }) => !item.credential_configured && !item.enabled)).toBe(true)
      expect(JSON.stringify(inventory)).not.toContain('synthetic-test-credential')
      await expect(host.executeTool('delegate', { prompt: 'test' }, 'inventory')).rejects.toThrow('not authorized')
      await expect(host.executeTool('mission_start', { goal: 'test' }, 'inventory')).rejects.toThrow('not authorized')
      await expect(host.executeTool('provider_inventory', {}, 'unknown')).rejects.toThrow('not authorized')
    } finally {
      await host.shutdown()
      if (oldProviders === undefined) delete process.env.DZ23_PROVIDERS
      else process.env.DZ23_PROVIDERS = oldProviders
      if (oldSentinel === undefined) delete process.env.DZ23_SENTINEL_API_KEY
      else process.env.DZ23_SENTINEL_API_KEY = oldSentinel
    }
  })

  it('rejects workspace reads outside the root granted by trusted composition', async () => {
    const userData = await tempRoot()
    const workspace = await tempRoot()
    const outside = await tempRoot()
    const host = createAgentRuntimeHost({
      userData,
      grants: { review: { scopes: ['workspace:read'], workspaceRoots: [workspace] } },
    })
    try {
      await host.init()
      expect(host.listTools().map((tool: { name: string }) => tool.name)).toContain('workspace_read')
      await expect(host.executeTool('workspace_read', { workspace: outside, path: '.' }, 'review')).rejects.toThrow()
    } finally {
      await host.shutdown()
    }
  })

  it('lists missions only for the selected project and keeps execution controls outside the workspace grant', async () => {
    const workspace = await tempRoot()
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      grants: {
        review: {
          scopes: ['workspace:read', 'memory:read', 'memory:write', 'mission:control'],
          projectIds: ['project-workspace-a'],
          workspaceRoots: [workspace],
          tools: ['mission_list', 'mission_status', 'mission_status_job', 'mission_pause', 'mission_cancel', 'workspace_read'],
        },
        workspaceOnly: {
          scopes: ['workspace:read'],
          projectIds: [],
          workspaceRoots: [workspace],
          tools: ['workspace_read'],
        },
      },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('mission_list')
      expect(names).toContain('mission_status')
      expect(names).toContain('mission_status_job')
      expect(names).toContain('mission_pause')
      expect(names).toContain('mission_cancel')
      expect(names).not.toContain('project_init')
      expect(names).not.toContain('mission_start')
      expect(names).not.toContain('mission_resume')
      await host.initializeProject('review', {
        project_id: 'project-workspace-a', workspace, repository: workspace,
      })
      const listed = await host.executeTool('mission_list', { project_id: 'project-workspace-a' }, 'review')
      expect(listed.ok).toBe(true)
      expect(listed.value).toMatchObject({ missions: [], total: 0 })
      const otherProject = await host.executeTool('mission_list', { project_id: 'project-workspace-b' }, 'review')
      expect(otherProject).toMatchObject({ ok: true, value: { missions: [] } })
      await expect(host.executeTool('mission_cancel', { job_id: 'job-1' }, 'review')).resolves.toMatchObject({ ok: false, error: { code: 'job_not_found' } })
      await expect(host.executeTool('mission_cancel', { job_id: 'job-1' }, 'workspaceOnly')).rejects.toThrow('not authorized')
      await expect(host.executeTool('project_init', { project_id: 'project-workspace-a' }, 'review')).rejects.toThrow('not authorized')
      await expect(host.initializeProject('review', { project_id: 'project-workspace-b', workspace, repository: workspace })).rejects.toThrow('not authorized')
    } finally {
      await host.shutdown()
    }
  })

  it('makes shutdown terminal for tool discovery and calls', async () => {
    const host = createAgentRuntimeHost({ userData: await tempRoot() })
    await host.init()
    await host.shutdown()
    expect(host.listTools()).toEqual([])
    await expect(host.executeTool('provider_inventory', {}, 'missing')).rejects.toThrow(/unavailable/i)
    await expect(host.init()).rejects.toThrow('shut down')
  })

  it('accepts only trusted ACP executor composition without opening billable mission dispatch', async () => {
    let executorCalls = 0
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      acpExecutor: async () => { executorCalls++; return {status: 'completed', content: 'fixture'} },
      grants: { review: {
        scopes: ['mission:control', 'memory:write', 'delegate:execute'],
        projectIds: ['project-a'],
        tools: ['mission_start', 'mission_resume'],
      } },
    })
    try {
      await host.init()
      expect(host.hasAcpExecutorInjection()).toBe(true)
      expect(host.listTools().map((tool: { name: string }) => tool.name)).not.toContain('mission_start')
      await expect(host.executeTool('mission_start', {project_id: 'project-a', goal: 'test'}, 'review')).rejects.toThrow('not authorized')
      expect(executorCalls).toBe(0)
    } finally {
      await host.shutdown()
      expect(host.hasAcpExecutorInjection()).toBe(false)
    }
  })

  it('uses bridge profiles for local model discovery while keeping billable execution disabled', async () => {
    let completionCalls = 0
    const complete = async () => { completionCalls++; throw new Error('completion must remain unavailable in this read-only test') }
    const adapter = createAgentRuntimeProvider([
      { name: 'Codex Account', auth_type: 'oauth', auth: { connected: true }, models: [{ id: 'codex-main' }] },
    ], complete)
    const host = createAgentRuntimeHost({
      userData: await tempRoot(),
      providerAdapter: adapter,
      grants: { discovery: {
        scopes: ['provider:discover'],
        tools: ['list_models', 'routing_explain', 'cost_estimate'],
      } },
    })
    try {
      await host.init()
      const names = host.listTools().map((tool: { name: string }) => tool.name)
      expect(names).toContain('list_models')
      expect(names).toContain('routing_explain')
      expect(names).toContain('cost_estimate')
      expect(names).not.toContain('discover_models')
      expect(names).not.toContain('delegate')
      expect(names).not.toContain('verify_model')
      await expect(host.executeTool('discover_models', { provider: adapter.rotation[0].split(':')[0] }, 'discovery')).rejects.toThrow('not authorized')
      const routing = await host.executeTool('routing_explain', {}, 'discovery')
      expect(routing.ok).toBe(true)
      expect(routing.value.targets).toEqual(expect.arrayContaining([expect.objectContaining({
        target: expect.stringContaining('codex-main'), eligible: false, reason: 'mixed_not_allowed',
      })]))
      const estimate = await host.executeTool('cost_estimate', { tool: 'delegate', prompt: 'review' }, 'discovery')
      expect(estimate.ok).toBe(true)
      expect(estimate.value).toMatchObject({ targets: [], max_total_cost_usd: null })
      expect(estimate.value.note).toMatch(/No eligible targets/)
      expect(completionCalls).toBe(0)
    } finally {
      await host.shutdown()
    }
  })
})
