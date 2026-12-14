// Stand-in identity provider + OpenAI-compatible API for the OAuth smoke test.
// Never used by a normal install: the app only talks to it when the three
// PARALLAX_OAUTH_OPENROUTER_* env vars point here.
import { createServer } from 'node:http'

const port = Number(process.argv[2] ?? 0)
const key = `sk-or-mock-${Math.random().toString(36).slice(2, 10)}`

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)

  // 1. Authorization page: approve immediately by redirecting to the callback.
  if (url.pathname === '/auth') {
    const callback = url.searchParams.get('callback_url')
    const state = url.searchParams.get('state') ?? ''
    if (!callback) {
      res.writeHead(400).end('missing callback_url')
      return
    }
    const target = new URL(callback)
    target.searchParams.set('code', 'mock-code-123')
    target.searchParams.set('state', state)
    res.writeHead(302, { location: target.toString() }).end()
    return
  }

  // 2. Code -> API key.
  if (url.pathname === '/api/v1/auth/keys' && req.method === 'POST') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw || '{}')
    const ok = body.code === 'mock-code-123' && typeof body.code_verifier === 'string' && body.code_verifier.length > 20
    if (!ok) {
      res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'invalid code' }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ key }))
    return
  }

  // 3. Credit usage.
  if (url.pathname === '/api/v1/key') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({ data: { usage: 0.42, limit: 20, label: 'Smoke' } }),
    )
    return
  }

  // 4. Catalog.
  if (url.pathname === '/api/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        data: [
          { id: 'mock/fast', name: 'Mock Fast' },
          { id: 'mock/smart', name: 'Mock Smart' },
        ],
      }),
    )
    return
  }

  // 5. Streaming chat, only for the issued key.
  if (url.pathname === '/api/v1/chat/completions' && req.method === 'POST') {
    const auth = req.headers.authorization ?? ''
    if (auth !== `Bearer ${key}`) {
      res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'invalid key' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    const chunks = ['Olá', ' do', ' mock', ' OAuth', '.']
    for (const text of chunks) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
      await new Promise((r) => setTimeout(r, 40))
    }
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 5 } })}\n\n`)
    res.write('data: [DONE]\n\n')
    res.end()
    return
  }

  res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
})

server.listen(port, '127.0.0.1', () => {
  console.log(`mock oauth server on http://127.0.0.1:${server.address().port}`)
})
