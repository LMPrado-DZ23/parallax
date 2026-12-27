import { afterEach, describe, expect, it } from 'vitest'
import { setTransport } from '../http'
import type { ProviderConfig } from '../types'
import { openaiAdapter } from './openai'

const provider: ProviderConfig = {
  id: 'local', name: 'Local', kind: 'openai', baseUrl: 'http://localhost/v1', requiresKey: false,
  enabled: true, models: [],
}

afterEach(() => setTransport(null))

describe('OpenAI-compatible stream model attribution', () => {
  it.each([
    ['alternate', 'alternate'],
    ['requested', undefined],
    [undefined, undefined],
  ])('reports the served model for %s', async (reported, expected) => {
    setTransport(async () => new Response(
      `data: ${JSON.stringify({ model: reported, choices: [{ delta: { content: 'hello' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
      { headers: { 'content-type': 'text/event-stream' } },
    ))
    const chunks: string[] = []
    const result = await openaiAdapter.stream({
      provider, model: { id: 'requested' }, messages: [], temperature: null,
      maxOutputTokens: 100, signal: new AbortController().signal,
    }, { onText: (text) => chunks.push(text), onReasoning: () => undefined })
    expect(chunks).toEqual(['hello'])
    expect(result.servedBy).toBe(expected)
    expect(result.stopReason).toBe('stop')
  })
})

describe('OpenAI-compatible multi-event attribution', () => {
  it.each([
    [['alternate', 'requested'], undefined],
    [['alternate', undefined], 'alternate'],
    [[undefined, 'alternate'], 'alternate'],
  ])('uses the last reported model in %s', async (models, expected) => {
    const events = models.map(model => 'data: ' + JSON.stringify({ model }) + '\n\n').join('')
    setTransport(async () => new Response(events + 'data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    }))
    const result = await openaiAdapter.stream({
      provider, model: { id: 'requested' }, messages: [], temperature: null,
      maxOutputTokens: 100, signal: new AbortController().signal,
    }, { onText: () => undefined, onReasoning: () => undefined })
    expect(result.servedBy).toBe(expected)
  })
})
