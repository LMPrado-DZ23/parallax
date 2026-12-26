import { describe, expect, it } from 'vitest'
import { setTransport } from '../http'
import { openaiAdapter } from './openai'
import type { ChatRequest } from './types'

const request: ChatRequest = {
  provider: { id: 'local', name: 'Local', kind: 'openai', baseUrl: 'http://127.0.0.1/v1', enabled: true, requiresKey: false, models: [] },
  model: { id: 'test' }, messages: [{ role: 'user', content: 'Olá' }],
  temperature: null, maxOutputTokens: 100, signal: new AbortController().signal,
}

function stream(chunks: unknown[]): Response {
  return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  })
}

describe('OpenAI compatible streamed refusals', () => {
  it('returns the complete refusal to the conversation engine', async () => {
    setTransport(async () => stream([
      { choices: [{ delta: { refusal: 'Não posso ' } }] },
      { choices: [{ delta: { refusal: 'atender.' }, finish_reason: 'stop' }] },
    ]))
    const text: string[] = []
    try {
      const result = await openaiAdapter.stream(request, { onText: (part) => text.push(part), onReasoning: () => {} })
      expect(result.refusal).toEqual({ explanation: 'Não posso atender.' })
      expect(text).toEqual([])
    } finally {
      setTransport(null)
    }
  })

  it('keeps ordinary responses classified as normal', async () => {
    setTransport(async () => stream([{ choices: [{ delta: { content: 'Olá', refusal: null }, finish_reason: 'stop' }] }]))
    const text: string[] = []
    try {
      const result = await openaiAdapter.stream(request, { onText: (part) => text.push(part), onReasoning: () => {} })
      expect(result.refusal).toBeUndefined()
      expect(text).toEqual(['Olá'])
    } finally {
      setTransport(null)
    }
  })
})
