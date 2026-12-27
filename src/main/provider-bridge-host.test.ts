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

  it('allows a cold local review synthesis beyond the ordinary request timeout', async () => {
    const child=new FakePythonChild()
    child.stdin.removeAllListeners('data')
    const host=createProviderBridgeHost({userData:path.resolve('test-user-data'),integrationDir:path.resolve('integrations/provider-bridge'),
      pythonExecutable:path.resolve('python.exe'),spawnProcess:vi.fn(()=>child) as never,requestTimeoutMs:10})
    hosts.push(host)
    const result=host.call('review_synthesize',[])
    await new Promise(resolve=>setTimeout(resolve,40))
    // Deliver the local reply after the ordinary timeout has elapsed.
    child.stdout.write(JSON.stringify({id:1,ok:true,result:{ok:true}})+'\n')
    await expect(result).resolves.toEqual({ok:true})
  })

  it('sends explicit OAuth CLI refresh writeback consent and rejects invalid input locally', async () => {
    const child = new FakePythonChild()
    const requests: unknown[] = []
    child.stdin.on('data', (chunk: Buffer) => requests.push(JSON.parse(chunk.toString('utf8'))))
    const spawnProcess = vi.fn(() => child)
    const host = createProviderBridgeHost({ userData: path.resolve('test-user-data'), integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'), spawnProcess: spawnProcess as never })
    hosts.push(host)
    await expect(host.setOAuthCliRefreshWriteback(' ', true)).rejects.toThrow('Invalid OAuth')
    await expect(host.setOAuthCliRefreshWriteback('Codex', undefined as never)).rejects.toThrow('Invalid OAuth')
    expect(spawnProcess).not.toHaveBeenCalled()
    await host.setOAuthCliRefreshWriteback('Codex', true)
    await host.setOAuthCliRefreshWriteback('Codex', false)
    expect(requests).toEqual([
      { id: 1, method: 'oauth_set_cli_refresh_writeback', args: ['Codex', true] },
      { id: 2, method: 'oauth_set_cli_refresh_writeback', args: ['Codex', false] },
    ])
  })

  it('starts a fresh sidecar after an unexpected exit without replaying requests', async () => {
    const first = new FakePythonChild()
    const second = new FakePythonChild()
    const spawnProcess = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second)
    const host = createProviderBridgeHost({userData:path.resolve('test-user-data'), integrationDir:path.resolve('integrations/provider-bridge'),
      pythonExecutable:path.resolve('python.exe'), spawnProcess:spawnProcess as never})
    hosts.push(host)
    await host.call('ping')
    first.emit('exit', 1, null)
    await expect(host.call('ping')).resolves.toMatchObject({ok:true})
    expect(spawnProcess).toHaveBeenCalledTimes(2)
  })

  it('does not dispatch a completion after cancellation during proxy startup', async () => {
    const child = new FakePythonChild()
    const host = createProviderBridgeHost({userData:path.resolve('test-user-data'), integrationDir:path.resolve('integrations/provider-bridge'),
      pythonExecutable:path.resolve('python.exe'), spawnProcess:vi.fn(() => child) as never})
    hosts.push(host)
    const controller = new AbortController()
    controller.abort()
    await expect(host.completeChat({providerName:'fixture',modelId:'model',protocol:'chat',
      messages:[{role:'user',content:'test'}],options:{signal:controller.signal}})).rejects.toMatchObject({name:'AbortError'})
    expect(child.stdin.readableLength).toBe(0)
  })

  it('cancels while proxy startup is pending without sending a completion', async () => {
    const child = new FakePythonChild()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const host = createProviderBridgeHost({userData:path.resolve('test-user-data'), integrationDir:path.resolve('integrations/provider-bridge'),
      pythonExecutable:path.resolve('python.exe'), spawnProcess:vi.fn(() => child) as never})
    hosts.push(host)
    const start = vi.spyOn(globalThis, 'fetch')
    const original = child.stdout.write.bind(child.stdout)
    child.stdout.write = ((...args: Parameters<typeof original>) => {
      void gate.then(() => original(...args))
      return true
    }) as typeof child.stdout.write
    try {
      const controller = new AbortController()
      const call = host.completeChat({providerName:'fixture',modelId:'model',protocol:'chat',
        messages:[{role:'user',content:'test'}],options:{signal:controller.signal}})
      controller.abort()
      await expect(call).rejects.toMatchObject({name:'AbortError'})
      expect(start).not.toHaveBeenCalled()
    } finally { release(); start.mockRestore() }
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

  it('translates plain text to Anthropic Messages without exposing an upstream credential', async () => {
    let observed: { url?: string; provider?: string; model?: string; system?: string; max_tokens?: number; authorization?: string } = {}
    const server = createServer(async (request, response) => {
      observed = { url: request.url, provider: String(request.headers['x-ai-bridge-provider'] ?? ''),
        authorization: request.headers.authorization, system: '' }
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      observed = { ...observed, model: body.model, system: body.system, max_tokens: body.max_tokens }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ content: [{ type: 'text', text: 'anthropic result' }], usage: { input_tokens: 3, output_tokens: 2 } }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const host = createProviderBridgeHost({ userData: path.resolve('test-user-data'), integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'), spawnProcess: vi.fn(() => new FakePythonChild(port)) as never })
    hosts.push(host)
    try {
      const result = await host.completeChat({ providerName: 'Claude OAuth', modelId: 'claude-sonnet', protocol: 'anthropic',
        messages: [{ role: 'system', content: 'Be concise' }, { role: 'user', content: 'review' }], options: { maxTokens: 50 } })
      expect(result.content).toBe('anthropic result')
      expect(observed).toMatchObject({ url: '/messages', provider: 'Claude OAuth', model: 'claude-sonnet', system: 'Be concise', max_tokens: 50 })
      expect(observed.authorization).toMatch(/^Bearer [A-Za-z0-9_-]{43}$/)
    } finally {
      await host.shutdown()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  })

  it('does not put provider response bodies in internal errors', async () => {
    const server = createServer(async (_request, response) => {
      response.writeHead(401, { 'content-type': 'text/plain' })
      response.end('access_token=provider-secret-sentinel')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const host = createProviderBridgeHost({ userData: path.resolve('test-user-data'), integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'), spawnProcess: vi.fn(() => new FakePythonChild(port)) as never })
    hosts.push(host)
    try {
      let caught: unknown
      try { await host.completeChat({ providerName: 'Codex Account', modelId: 'codex-main', protocol: 'chat', messages: [{ role: 'user', content: 'review' }], options: {} }) }
      catch (error) { caught = error }
      expect(caught).toMatchObject({ status: 401 })
      expect(String(caught)).not.toContain('provider-secret-sentinel')
    } finally {
      await host.shutdown()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  })

  it('bounds non-2xx response bodies and times out a stalled error stream', async () => {
    let requestCount = 0
    const server = createServer((_request, response) => {
      requestCount++
      response.writeHead(requestCount === 2 ? 502 : 500, { 'content-type': 'text/plain' })
      if (requestCount === 2) response.flushHeaders()
      else response.end(Buffer.alloc(2 * 1024 * 1024 + 1, 0x78))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const host = createProviderBridgeHost({ userData: path.resolve('test-user-data'), integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'), spawnProcess: vi.fn(() => new FakePythonChild(port)) as never })
    hosts.push(host)
    try {
      await expect(host.completeChat({ providerName: 'Codex Account', modelId: 'codex-main', protocol: 'chat',
        messages: [{ role: 'user', content: 'review' }], options: {} })).rejects.toThrow('Provider response exceeded the size limit.')
      const controller = new AbortController()
      const call = host.completeChat({ providerName: 'Codex Account', modelId: 'codex-main', protocol: 'chat',
        messages: [{ role: 'user', content: 'review' }], options: { timeoutMs: 15, signal: controller.signal } })
      await expect(call).rejects.toMatchObject({ status: 408 })
    } finally {
      await host.shutdown()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  })

  it('honors short request deadlines and distinguishes timeout from caller cancellation', async () => {
    const server = createServer((_request, response) => { setTimeout(() => { if (!response.destroyed) response.end('{}') }, 100) })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as { port: number }).port
    const host = createProviderBridgeHost({ userData: path.resolve('test-user-data'), integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: path.resolve('python.exe'), spawnProcess: vi.fn(() => new FakePythonChild(port)) as never })
    hosts.push(host)
    const request = { providerName: 'Codex Account', modelId: 'codex-main', protocol: 'chat', messages: [{ role: 'user', content: 'review' }] }
    try {
      await expect(host.completeChat({ ...request, options: { timeoutMs: 10 } })).rejects.toMatchObject({ status: 408 })
      const controller = new AbortController()
      const call = host.completeChat({ ...request, options: { timeoutMs: 1000, signal: controller.signal } })
      setTimeout(() => controller.abort(), 10)
      await expect(call).rejects.toMatchObject({ name: 'AbortError' })
    } finally {
      await host.shutdown()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  })
})
