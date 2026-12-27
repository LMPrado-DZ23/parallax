import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createParallaxRuntimeBridge } from './runtime-bridge'

describe('mission start desktop consent window', () => {
  it('allows time for owner consent on every mission start route', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-consent-'))
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    try {
      await writeFile(join(root, 'dz23-mcp-runtime.json'), JSON.stringify({
        version: 1, url: 'http://127.0.0.1:43210', token: 'a'.repeat(64),
      }))
      const paths: string[] = []
      const fetchImpl: typeof fetch = async input => {
        paths.push(String(input))
        return new Response('{}', { status: 200 })
      }
      const bridge = createParallaxRuntimeBridge(root, fetchImpl)
      const project_id = `parallax-${'a'.repeat(32)}`
      const request_id = '8ac2a930-9b4a-4e74-994b-300f376982eb'
      await bridge.startOriginalMission!({ request: { project_id }, policy: { kind: 'cli_review' } })
      await bridge.startProviderMission!({ request_id, request: { project_id } })
      await bridge.startAcpMission({ request_id, project_id, goal: 'Review change',
        executor_profile_id: `parallax-acp-${'1'.repeat(32)}`,
        reviewer_profile_id: `parallax-acp-${'2'.repeat(32)}` })
      expect(paths).toEqual(['start-original', 'start-provider', 'start-acp']
        .map(route => `http://127.0.0.1:43210/v1/missions/${route}`))
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([300_000, 300_000, 300_000])
    } finally {
      timeout.mockRestore()
      await rm(root, { recursive: true, force: true })
    }
  })
})
