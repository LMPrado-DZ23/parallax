import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startDz23McpRuntimeBridge } from '../main/dz23-mcp-runtime-bridge'
import { createParallaxRuntimeBridge } from './runtime-bridge'
import { createParallaxServer } from './server'

const project = 'parallax-0123456789abcdef0123456789abcdef'
const input = {
  request: {
    project_id: project, mission_id: 'mission-01', goal: 'Implement a change',
    idempotency_key: 'retry-key-01', acceptance_criteria: ['Review the change'],
    plan: { nodes: [
      { id: 'work', role: 'worker', prompt: 'Implement the change' },
      { id: 'review', role: 'reviewer', prompt: 'Review the change', depends_on: ['work'] },
    ] },
  },
  policy: {
    executorTarget: 'openai:fixture-worker', reviewerTarget: 'anthropic:fixture-reviewer',
    targets: [
      { providerId: 'openai', model: 'fixture-worker', baseURL: 'https://api.openai.com/v1', authSource: 'key', inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
      { providerId: 'anthropic', model: 'fixture-reviewer', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth', inputPricePerMillionUsd: 3, outputPricePerMillionUsd: 4 },
    ],
    dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 10,
  },
}

const cleanup: Array<() => Promise<unknown>> = []
afterEach(async () => {
  const errors: unknown[] = []
  for (const close of cleanup.splice(0).reverse()) {
    try { await close() } catch (error) { errors.push(error) }
  }
  if (errors.length) throw new AggregateError(errors, 'MCP integration cleanup failed')
})

async function connect(startOriginalMission: NonNullable<Parameters<typeof startDz23McpRuntimeBridge>[0]['startOriginalMission']>, args: unknown = input) {
  const root = await mkdtemp(join(tmpdir(), 'parallax-original-mcp-'))
  cleanup.push(() => rm(root, { recursive: true, force: true }))
  const unused = async () => { throw new Error('Unexpected operation') }
  const bridge = await startDz23McpRuntimeBridge({
    dataDir: root, startOriginalMission,
    listProjects: unused, listCliInventory: unused, listAcpProfiles: unused,
    providerInventory: unused, listDesktopTargets: unused, changeDesktopTarget: unused,
    providerCatalog: unused, providerGatewayStatus: unused, beginProviderOAuth: unused,
    cancelProviderOAuth: unused, listMissions: unused, missionStatus: unused,
    startAcpMission: unused, pauseMission: unused, resumeMission: unused, cancelMission: unused,
  })
  cleanup.push(() => bridge.close())
  const server = createParallaxServer({ env: {}, dataDir: root, runtimeBridge: createParallaxRuntimeBridge(root) })
  cleanup.push(() => server.close())
  const client = new Client({ name: 'original-mission-integration-test', version: '1.0.0' })
  cleanup.push(() => client.close())
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.server.connect(serverTransport)
  await client.connect(clientTransport)
  return () => client.callTool({ name: 'mission_start_original', arguments: args as Record<string, unknown> })
}

describe('mission_start_original through the desktop runtime bridge', () => {
  it('forwards explicit per-node model selection through MCP and the desktop bridge', async () => {
    const args = {...input, policy: {...input.policy, targetByNode: {work: 'openai:fixture-worker'}}}
    const start = vi.fn(async (_value: unknown) => ({status: 'cancelled'}))
    const call = await connect(start, args)
    expect((await call()).isError).toBeFalsy()
    expect(start).toHaveBeenCalledWith(args, expect.anything())
  })
  it('forwards identical retry requests and returns the bounded receipt', async () => {
    const start = vi.fn(async (_input: unknown) => ({
      status: 'started', project_id: project, mission_id: 'mission-01',
      job_id: 'job-cccccccc-cccc-cccc-cccc-cccccccccccc', job_status: 'queued',
      private_detail: 'must not be returned',
    }))
    const call = await connect(start)
    const first = await call()
    const retry = await call()
    expect(start).toHaveBeenCalledTimes(2)
    expect(start.mock.calls.map(args => args[0])).toEqual([input, input])
    expect(first.isError).toBeFalsy()
    expect(retry).toEqual(first)
    expect(JSON.stringify(first)).toContain('job-cccccccc-cccc-cccc-cccc-cccccccccccc')
    expect(JSON.stringify(first)).not.toContain('must not be returned')
  })

  it('returns owner cancellation without a job receipt', async () => {
    const start = vi.fn(async () => ({ status: 'cancelled' }))
    const call = await connect(start)
    const result = await call()
    expect(start).toHaveBeenCalledTimes(1)
    expect(result.isError).toBeFalsy()
    expect(JSON.stringify(result)).toContain('cancelled')
    expect(JSON.stringify(result)).not.toContain('job_id')
  })

  it('rejects a receipt for a different mission', async () => {
    const call = await connect(async () => ({
      status: 'started', project_id: project, mission_id: 'other',
      job_id: 'job-cccccccc-cccc-cccc-cccc-cccccccccccc', job_status: 'queued',
    }))
    expect((await call()).isError).toBeTruthy()
  })
})
