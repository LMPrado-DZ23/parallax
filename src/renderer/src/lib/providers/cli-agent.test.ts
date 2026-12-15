import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CliAgentEvent, CliAgentTurn } from '../../../../shared/bridge'

// A fake desktop bridge: records calls and lets each test push CLI events.
const fake = vi.hoisted(() => {
  const state = {
    listener: null as ((event: { id: string } & Record<string, unknown>) => void) | null,
    streams: [] as Array<{ id: string; cliId: string; turn: unknown }>,
    cancels: [] as string[],
  }
  return state
})

vi.mock('../platform', () => ({
  bridge: {
    cliAgents: {
      scan: async () => [],
      login: async () => undefined,
      stream: async (id: string, cliId: string, turn: unknown) => {
        fake.streams.push({ id, cliId, turn })
      },
      cancel: async (id: string) => {
        fake.cancels.push(id)
      },
      onEvent: (listener: (event: { id: string } & Record<string, unknown>) => void) => {
        fake.listener = listener
        return () => undefined
      },
    },
  },
}))

const { cliAgentAdapter } = await import('./cli-agent')
const { ProviderError } = await import('./types')

function request(signal = new AbortController().signal) {
  return {
    provider: { id: 'cli-qwen', name: 'Qwen Code (CLI)', kind: 'cli-agent' as const, baseUrl: '', enabled: true, requiresKey: false, models: [], cliId: 'qwen' },
    model: { id: 'default', label: 'Qwen Code · modelo padrão da CLI' },
    system: 'Seja breve.',
    messages: [{ role: 'user' as const, content: 'Oi' }],
    temperature: null,
    maxOutputTokens: 1000,
    signal,
  }
}

function emit(event: CliAgentEvent) {
  const last = fake.streams[fake.streams.length - 1]
  fake.listener?.({ id: last.id, ...event })
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  fake.streams.length = 0
  fake.cancels.length = 0
})

describe('adapter de IA por CLI', () => {
  it('manda a fala para a CLI certa e junta texto, raciocínio, uso e modelo', async () => {
    const texts: string[] = []
    const reasoning: string[] = []
    const result = cliAgentAdapter.stream(request(), { onText: (t) => texts.push(t), onReasoning: (t) => reasoning.push(t) })
    await flush()
    expect(fake.streams[0].cliId).toBe('qwen')
    expect((fake.streams[0].turn as CliAgentTurn).messages).toEqual([{ role: 'user', content: 'Oi' }])
    emit({ type: 'init', model: 'qwen3.8-flash' })
    emit({ type: 'reasoning', text: 'pensando' })
    emit({ type: 'delta', text: 'Olá' })
    emit({ type: 'usage', input: 10, output: 2 })
    emit({ type: 'done' })
    await expect(result).resolves.toMatchObject({ inputTokens: 10, outputTokens: 2, servedBy: 'qwen3.8-flash' })
    expect(texts).toEqual(['Olá'])
    expect(reasoning).toEqual(['pensando'])
  })

  it('erro da CLI vira ProviderError com a mensagem dela, sem trocar de provedor', async () => {
    const result = cliAgentAdapter.stream(request(), { onText: () => undefined, onReasoning: () => undefined })
    await flush()
    emit({ type: 'error', message: 'A Qwen Code não está logada.' })
    await expect(result).rejects.toBeInstanceOf(ProviderError)
    await expect(result).rejects.toThrow('não está logada')
  })

  it('Parar depois que a fala começou chega à CLI (cancela o processo)', async () => {
    const controller = new AbortController()
    const result = cliAgentAdapter.stream(request(controller.signal), { onText: () => undefined, onReasoning: () => undefined })
    await flush()
    controller.abort()
    await expect(result).rejects.toThrow('interrompida')
    expect(fake.cancels).toEqual([fake.streams[0].id])
  })

  it('provedor sem CLI associada é recusado', async () => {
    const bad = { ...request(), provider: { ...request().provider, cliId: undefined } }
    await expect(cliAgentAdapter.stream(bad, { onText: () => undefined, onReasoning: () => undefined })).rejects.toThrow('nenhuma CLI')
  })
})
