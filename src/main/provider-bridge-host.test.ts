import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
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

  constructor(private readonly proxyPort = 1) {
    super()
    this.stdin.on('data', (chunk: Buffer) => {
      const request = JSON.parse(chunk.toString('utf8'))
      const result = request.method === 'start_proxy'
        ? { ok: true, port: this.proxyPort, base_url: `http://127.0.0.1:${this.proxyPort}` }
        : { ok: true, service: 'parallax-provider-bridge' }
      this.stdout.write(JSON.stringify({
        id: request.id,
        ok: true,
        result,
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

  it('sends agent completions only to the authenticated loopback bridge', async () => {
    let observed: { url?: string; authorization?: string; provider?: string; model?: string } = {}
    const server = createServer(async (request, response) => {
      observed = { url: request.url, authorization: request.headers.authorization, provider: String(request.headers['x-ai-bridge-provider'] ?? '') }
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      observed.model = JSON.parse(Buffer.concat(chunks).toString('utf8')).model
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ choices: [{ message: { content: 'review result' } }], usage: { total_tokens: 4 } }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const child = new FakePythonChild(port)
    const spawnProcess = vi.fn(() => child)
    const host = createProviderBridgeHost({
      userData: path.resolve('test-user-data'),
      integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'),
      spawnProcess: spawnProcess as never,
    })
    hosts.push(host)
    try {
      const result = await host.completeChat({ providerName: 'Codex Account', modelId: 'codex-main', protocol: 'chat', messages: [{ role: 'user', content: 'review' }], options: {} })
      expect(result).toMatchObject({ content: 'review result', usage: { total_tokens: 4 } })
      expect(observed).toMatchObject({ url: '/chat/completions', provider: 'Codex Account', model: 'codex-main' })
      expect(observed.authorization).toMatch(/^Bearer [A-Za-z0-9_-]{43}$/)
    } finally {
      await host.shutdown()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  })

  it('translates plain text to the Responses protocol for OAuth-backed models', async () => {
    let observed: { url?: string; model?: string; store?: boolean; input?: unknown } = {}
    const server = createServer(async (request, response) => {
      observed.url = request.url
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      observed = { ...observed, model: body.model, store: body.store, input: body.input }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ output_text: 'responses result', usage: { total_tokens: 5 } }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const host = createProviderBridgeHost({
      userData: path.resolve('test-user-data'), integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'), spawnProcess: vi.fn(() => new FakePythonChild(port)) as never,
    })
    hosts.push(host)
    try {
      const result = await host.completeChat({ providerName: 'Codex Account', modelId: 'codex-main', protocol: 'responses',
        messages: [{ role: 'system', content: 'Be precise' }, { role: 'user', content: 'review' }], options: { maxTokens: 100 } })
      expect(result.content).toBe('responses result')
      expect(observed).toMatchObject({ url: '/responses', model: 'codex-main', store: false,
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'review' }] }] })
    } finally {
      await host.shutdown()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  })
})
