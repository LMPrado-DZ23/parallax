// Adapter for the user's own Claude Code binary ("Claude — sua assinatura").
//
// No key, no token: the main process runs the installed CLI with tools disabled
// and relays its stream. This adapter only normalizes the events.
import type { ClaudeCodeEvent } from '../../../../shared/bridge'
import { bridge } from '../platform'
import type { ModelInfo, ProviderConfig } from '../types'
import { ProviderError, type ChatRequest, type ChatResult, type ProviderAdapter, type StreamHandlers } from './types'

interface Pending {
  id: string
  onText: (delta: string) => void
  onReasoning: (delta: string) => void
  finish: (result: ChatResult) => void
  fail: (error: Error) => void
  result: ChatResult
}

const pending = new Map<string, Pending>()
let subscribed = false

function ensureSubscribed(): void {
  if (subscribed) return
  const api = bridge?.claudeCode
  if (!api) return
  subscribed = true
  api.onEvent((event: ClaudeCodeEvent & { id: string }) => {
    const entry = pending.get(event.id)
    if (!entry) return
    switch (event.type) {
      case 'delta':
        entry.onText(event.text)
        break
      case 'reasoning':
        entry.onReasoning(event.text)
        break
      case 'usage':
        entry.result.inputTokens = event.input
        entry.result.outputTokens = event.output
        break
      case 'done':
        entry.result.stopReason = event.stopReason
        pending.delete(event.id)
        entry.finish(entry.result)
        break
      case 'error':
        pending.delete(event.id)
        entry.fail(new ProviderError(event.message))
        break
      case 'init':
        // The CLI reports where the credential came from. If it is not the
        // subscription, say so on the message instead of silently billing a key.
        if (event.apiKeySource && /api[_-]?key/i.test(event.apiKeySource)) {
          entry.result.notice = `Esta resposta usou a chave de API (${event.apiKeySource}), não a assinatura Claude.`
        }
        break
    }
  })
}

function abortError(): DOMException {
  return new DOMException('A requisição foi interrompida.', 'AbortError')
}

export const claudeCodeAdapter: ProviderAdapter = {
  async stream(request: ChatRequest, handlers: StreamHandlers): Promise<ChatResult> {
    const api = bridge?.claudeCode
    if (!api) {
      throw new ProviderError('O Claude Code só funciona no aplicativo desktop.')
    }
    if (request.signal.aborted) throw abortError()

    ensureSubscribed()
    const id = `claude-${request.provider.id}-${crypto.randomUUID()}`
    const result: ChatResult = {}

    return new Promise<ChatResult>((resolve, reject) => {
      // The IPC call returns as soon as the turn starts; the abort listener has
      // to stay until the turn itself finishes, or "Parar" would not reach the CLI.
      const settle = <T,>(fn: (value: T) => void) => (value: T) => {
        request.signal.removeEventListener('abort', onAbort)
        fn(value)
      }
      const finish = settle(resolve)
      const fail = settle(reject)
      const entry: Pending = {
        id,
        onText: handlers.onText,
        onReasoning: handlers.onReasoning,
        finish,
        fail,
        result
      }
      pending.set(id, entry)

      const onAbort = () => {
        pending.delete(id)
        void api.cancel(id)
        fail(abortError())
      }
      request.signal.addEventListener('abort', onAbort, { once: true })

      void api
        .stream(id, {
          seat: request.model.label ?? request.model.id,
          systemPrompt: request.system ?? '',
          model: request.model.id,
          messages: request.messages.map((turn) => ({ role: turn.role, content: turn.content }))
        })
        .catch((err: unknown) => {
          pending.delete(id)
          fail(err instanceof Error ? err : new ProviderError(String(err)))
        })
    })
  },

  async listModels(provider: ProviderConfig): Promise<ModelInfo[]> {
    // The CLI has no catalog command; the preset carries the aliases it accepts.
    return provider.models
  }
}
