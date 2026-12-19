import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProviderBridgeHost } from './provider-bridge-host'

class FakePythonChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  kill = vi.fn(() => {
    queueMicrotask(() => this.emit('exit', 0, null))
    return true
  })

  constructor() {
    super()
    this.stdin.on('data', (chunk: Buffer) => {
      const request = JSON.parse(chunk.toString('utf8'))
      this.stdout.write(JSON.stringify({
        id: request.id,
        ok: true,
        result: { ok: true, service: 'parallax-provider-bridge' },
      }) + '\n')
    })
    this.stdin.on('end', () => queueMicrotask(() => this.emit('exit', 0, null)))
  }
}

describe('Provider bridge host', () => {
  const hosts: Array<ReturnType<typeof createProviderBridgeHost>> = []
  afterEach(async () => {
    await Promise.all(hosts.splice(0).map(host => host.shutdown()))
  })

  it('uses a shell-free JSONL subprocess with isolated OAuth and config paths', async () => {
    const previousSecret = process.env.AI_BRIDGE_TEST_SECRET
    process.env.AI_BRIDGE_TEST_SECRET = 'must-not-reach-sidecar'
    const fake = new FakePythonChild()
    const spawnProcess = vi.fn(() => fake)
    const userData = path.resolve('test-user-data')
    const host = createProviderBridgeHost({
      userData,
      integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'),
      spawnProcess: spawnProcess as never,
    })
    hosts.push(host)
    try {
      const result = await host.call('ping') as { service: string }
      expect(result.service).toBe('parallax-provider-bridge')
      const [, args, options] = spawnProcess.mock.calls[0] as unknown as [string, string[], { shell: boolean; env: Record<string, string> }]
      expect(args).toEqual(['-u', '-m', 'ai_bridge.parallax_service'])
      expect(options.shell).toBe(false)
      expect(options.env.AI_BRIDGE_HOME).toBe(path.join(userData, 'provider-bridge'))
      expect(options.env.CODEX_HOME).toBe(path.join(userData, 'provider-bridge', 'oauth', 'codex'))
      expect(options.env.AI_BRIDGE_CLAUDE_CREDENTIALS).toBe(path.join(userData, 'provider-bridge', 'oauth', 'claude', 'credentials.json'))
      expect(options.env.AI_BRIDGE_LOCAL_TOKEN).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(host.proxyCredential()).toMatch(/^Bearer [A-Za-z0-9_-]{43}$/)
      expect(options.env.AI_BRIDGE_TEST_SECRET).toBeUndefined()
    } finally {
      if (previousSecret === undefined) delete process.env.AI_BRIDGE_TEST_SECRET
      else process.env.AI_BRIDGE_TEST_SECRET = previousSecret
    }
  })

  it('rejects calls after shutdown without spawning a process', async () => {
    const spawnProcess = vi.fn(() => new FakePythonChild())
    const host = createProviderBridgeHost({
      userData: path.resolve('test-user-data'),
      integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'),
      spawnProcess: spawnProcess as never,
    })
    hosts.push(host)
    await host.shutdown()
    await expect(host.call('ping')).rejects.toThrow('shut down')
    expect(spawnProcess).not.toHaveBeenCalled()
  })
})
