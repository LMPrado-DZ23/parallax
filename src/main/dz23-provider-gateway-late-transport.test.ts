import { describe, expect, it } from 'vitest'
import { startLocalProviderGateway } from './dz23-provider-gateway'

describe('gateway late transport cleanup', () => {
  it('returns the deadline response before a non-cooperative transport settles and cancels its late body', async () => {
    let finish!: (response: Response) => void
    let cancelled!: () => void
    const lateCancelled = new Promise<void>(resolve => { cancelled = resolve })
    const transport = new Promise<Response>(resolve => { finish = resolve })
    const gateway = await startLocalProviderGateway({
      keys: {keyFor: () => 'fixture-key'} as never, chatgpt: {} as never,
      allowedOrigins: {demo: ['https://provider.example']},
      allowedPaths: {demo: {GET: [], POST: ['/v1/chat/completions']}},
      allowedModels: {demo: ['demo-model']},
      allowedAuth: {demo: {providerId: 'demo', header: 'authorization', source: 'key'}},
      maxCalls: 1, authorize: () => true, timeoutMs: 30, fetcher: async () => transport,
    })
    const deadline = setTimeout(() => finish(new Response('{}')), 1500)
    try {
      const response = await fetch(gateway.url, {method: 'POST', headers: {authorization: `Bearer ${gateway.token}`},
        body: JSON.stringify({providerId: 'demo', url: 'https://provider.example/v1/chat/completions', method: 'POST',
          headers: {'content-type': 'application/json'}, body: '{"model":"demo-model"}',
          auth: {providerId: 'demo', header: 'authorization', source: 'key'},
          dispatchContext: {schema_version: 1, scope: 'system', operation: 'verify_model', provider: 'demo', model: 'demo-model',
            reservation_id: 'r', attempt_id: 'a', provider_call_id: 'c'}})})
      expect(response.status).toBe(504)
      finish(new Response(new ReadableStream({cancel() { cancelled() }}), {headers: {'content-type': 'application/json'}}))
      await lateCancelled
    } finally {
      clearTimeout(deadline)
      await gateway.close()
    }
  })
})
