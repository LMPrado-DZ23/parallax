// Adapter for the other AI CLIs installed on this machine (Gemini CLI, Codex,
// Qwen Code, …). The main process runs the CLI read-only and relays a
// normalized stream; this adapter only routes the events to the right turn.
import type { CliAgentEvent } from '../../../../shared/bridge'
import { bridge } from '../platform'
import type { ModelInfo, ProviderConfig } from '../types'
import { ProviderError, type ChatRequest, type ChatResult, type ProviderAdapter } from './types'

interface Pending {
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
  const api = bridge?.cliAgents
  if (!api) return
  subscribed = true
  api.onEvent((event: CliAgentEvent & { id: string }) => {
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
        if (event.model) entry.result.servedBy = event.model
        break
    }
  })
}

function abortError(): DOMException {
  return new DOMException('A requisição foi interrompida.', 'AbortError')
}

export const cliAgentAdapter: ProviderAdapter = {
  async stream(request: ChatRequest, handlers): Promise<ChatResult> {
    const api = bridge?.cliAgents
    if (!api) throw new ProviderError('As IAs por linha de comando só funcionam no aplicativo desktop.')
    const cliId = request.provider.cliId
    if (!cliId) throw new ProviderError('Este provedor não está ligado a nenhuma CLI.')
    if (request.signal.aborted) throw abortError()

    ensureSubscribed()
    const id = `cli-${cliId}-${crypto.randomUUID()}`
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
      pending.set(id, { onText: handlers.onText, onReasoning: handlers.onReasoning, finish, fail, result })

      const onAbort = () => {
        pending.delete(id)
        void api.cancel(id)
        fail(abortError())
      }
      request.signal.addEventListener('abort', onAbort, { once: true })

      void api
        .stream(id, cliId, {
          seat: request.model.label ?? request.model.id,
          systemPrompt: request.system ?? '',
          model: request.model.id,
          messages: request.messages.map((turn) => ({ role: turn.role, content: turn.content })),
        })
        .catch((err: unknown) => {
          pending.delete(id)
          fail(err instanceof Error ? err : new ProviderError(String(err)))
        })
    })
  },

  async listModels(provider: ProviderConfig): Promise<ModelInfo[]> {
    // CLIs have no common catalog command; "default" lets each one choose.
    return provider.models
  },
}
