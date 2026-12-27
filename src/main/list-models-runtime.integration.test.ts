import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createAgentRuntimeHost } from './agent-runtime-host'
import { createDefaultProviderAdapter } from './agent-runtime-entry.js'
import { startDz23McpRuntimeBridge } from './dz23-mcp-runtime-bridge'

it('projects the real local runtime list_models through the desktop HTTP bridge without inference', async () => {
  const root = await mkdtemp(join(process.cwd(), '.tmp-list-models-'))
  const network = vi.fn(async (): Promise<never> => { throw new Error('Network access forbidden') })
  vi.stubGlobal('fetch', network)
  const host = createAgentRuntimeHost({
    userData: root,
    routingEnvironment: {},
    providerAdapter: createDefaultProviderAdapter({ CUSTOM_MODEL: 'local-test-model', CUSTOM_BASE_URL: 'http://127.0.0.1:11434/v1' }),
    grants: { inventory: { scopes: ['provider:discover'], tools: ['list_models'] } },
  })
  let bridge: Awaited<ReturnType<typeof startDz23McpRuntimeBridge>> | undefined
  try {
    await host.init()
    const raw = await host.executeTool('list_models', {}, 'inventory')
    expect(raw.ok).toBe(true)
    expect(Array.isArray(raw.value)).toBe(true)
    expect(raw.value.length).toBeGreaterThan(0)
    expect(raw.value[0]).toHaveProperty('base_url')
    const unused = async (): Promise<never> => { throw new Error('Unexpected bridge operation') }
    bridge = await startDz23McpRuntimeBridge({
      dataDir: root, listProjects: unused, listCliInventory: unused, listAcpProfiles: unused,
      providerInventory: unused, listDesktopTargets: unused, changeDesktopTarget: unused,
      providerCatalog: unused, providerGatewayStatus: unused, beginProviderOAuth: unused, cancelProviderOAuth: unused,
      listMissions: unused, missionStatus: unused, startAcpMission: unused, pauseMission: unused,
      resumeMission: unused, cancelMission: unused,
      inspectAgentRuntimeTool: async (input, control) => {
        control.signal.throwIfAborted()
        const result = await host.executeTool(input.tool, input.arguments, 'inventory', control.signal)
        if (!result.ok) throw new Error('Runtime rejected inspection')
        return result.value
      },
    })
    const descriptor = JSON.parse(await readFile(bridge.descriptorPath, 'utf8')) as { url: string; token: string }
    const { request } = await import('node:http')
    const post = (body: unknown, authenticated = true) => new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const req = request(descriptor.url + '/v1/runtime/inspect', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(authenticated ? { authorization: 'Bearer ' + descriptor.token } : {}) },
      }, res => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { data += chunk })
        res.on('end', () => {
          try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }) } catch (error) { reject(error) }
        })
      })
      req.on('error', reject)
      req.end(JSON.stringify(body))
    })
    const input = { tool: 'list_models', arguments: {} }
    expect((await post(input, false)).status).toBe(401)
    expect((await post({ ...input, arguments: { refresh: true } })).status).toBe(400)
    const response = await post(input)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ value: raw.value.map((row: Record<string, unknown>) => ({
      provider: row.provider, model: row.model, tier: row.tier, enabled: row.enabled,
      location: row.location, inference_verified: row.inference_verified,
    })) })
    expect(network).not.toHaveBeenCalled()
  } finally {
    try { await bridge?.close() } finally {
      try { await host.shutdown() } finally {
        vi.unstubAllGlobals()
        await rm(root, { recursive: true, force: true })
      }
    }
  }
})
