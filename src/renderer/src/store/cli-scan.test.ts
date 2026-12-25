import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CliAgentInfo } from '../../../shared/bridge'

const found: CliAgentInfo[] = [
  { id: 'gemini', name: 'Gemini CLI', vendor: 'Google', billing: '', installed: true, usable: true, canLogin: true },
  { id: 'grok', name: 'Grok CLI', vendor: 'xAI', billing: '', installed: true, usable: false, reason: 'não comprovada', canLogin: false },
  { id: 'kimi', name: 'Kimi Code', vendor: 'Moonshot AI', billing: '', installed: false, usable: false, canLogin: false },
  { id: 'ollama', name: 'Ollama', vendor: 'Ollama', billing: '', installed: true, usable: false, reason: 'API local', canLogin: false },
]

// The store captures platform exports on import. A previous no-isolate file
// may already have cached it with the web platform.
vi.hoisted(()=>vi.resetModules())
vi.mock('../lib/platform', () => ({
  bridge: { runtime: 'desktop', cliAgents: { scan: async () => found }, chatgpt:{accounts:async()=>[]}, keys: {
    list:async()=>[],remove:async()=>undefined,set:async()=>undefined,
  } },
  hasBackend: true,
  newId: () => crypto.randomUUID(),
}))

vi.mock('idb-keyval', () => ({
  del: vi.fn(async () => undefined),
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
}))

const { useStore, providerProblem } = await import('./index')

beforeEach(()=>{
  useStore.setState({providers:[],cliAgents:[],settings:{...useStore.getState().settings,cliDismissed:[]}})
})
afterAll(()=>{
  vi.doUnmock('../lib/platform')
  vi.doUnmock('idb-keyval')
  vi.resetModules()
})

describe('reconhecimento automático das CLIs', () => {
  it('adiciona e ativa só as usáveis, mais o Ollama pela API local, sem clique', async () => {
    useStore.setState({ providers: [], settings: { ...useStore.getState().settings, cliDismissed: [] } })
    await useStore.getState().scanCliAgents()
    const ids = useStore.getState().providers.map((p) => p.id)
    expect(ids).toContain('cli-gemini')
    expect(ids).toContain('ollama')
    expect(ids).not.toContain('cli-grok')
    expect(ids).not.toContain('cli-kimi')
    expect(useStore.getState().providers.find((p) => p.id === 'cli-gemini')).toMatchObject({ enabled: true, kind: 'cli-agent', requiresKey: false })
  })

  it('uma segunda busca não duplica os provedores', async () => {
    await useStore.getState().scanCliAgents()
    await useStore.getState().scanCliAgents()
    expect(useStore.getState().providers.filter((p) => p.id === 'cli-gemini')).toHaveLength(1)
  })

  it('CLI removida pelo usuário não volta sozinha', async () => {
    await useStore.getState().scanCliAgents()
    useStore.getState().removeProvider('cli-gemini')
    expect(useStore.getState().settings.cliDismissed).toContain('gemini')
    await useStore.getState().scanCliAgents()
    expect(useStore.getState().providers.some((p) => p.id === 'cli-gemini')).toBe(false)
  })

  it('prontidão explica CLI ausente ou não usável', async () => {
    await useStore.getState().scanCliAgents()
    const state = useStore.getState()
    const base = { name: 'x', kind: 'cli-agent' as const, baseUrl: '', enabled: true, requiresKey: false, models: [] }
    expect(providerProblem(state, { ...base, id: 'cli-kimi', cliId: 'kimi' })).toMatch(/não foi encontrada/)
    expect(providerProblem(state, { ...base, id: 'cli-grok', cliId: 'grok' })).toBe('não comprovada')
  })
})
