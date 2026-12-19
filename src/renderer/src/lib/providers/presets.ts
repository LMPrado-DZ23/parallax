import type { CliAgentInfo } from '../../../../shared/bridge'
import type { ModelInfo, ProviderConfig, ProviderKind } from '../types'

export interface ProviderPreset {
  id: string
  name: string
  kind: ProviderKind
  baseUrl: string
  requiresKey: boolean
  description: string
  keyUrl?: string
  /** Whether the provider accepts requests straight from a web page (CORS). */
  browserSupport: 'yes' | 'unknown' | 'no'
  defaults?: Partial<ProviderConfig>
  models?: ModelInfo[]
  /** Built-in presets are added on first run. */
  builtIn?: boolean
}

export const DEMO_PROVIDER_ID = 'demo'

const CLAUDE_MODELS: ModelInfo[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', maxOutput: 128000, adaptiveThinking: true, effort: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', maxOutput: 128000, adaptiveThinking: true, effort: true },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', maxOutput: 64000, adaptiveThinking: false, effort: false },
  { id: 'claude-fable-5-1', label: 'Claude Fable 5.1', maxOutput: 128000, adaptiveThinking: true, effort: true },
]

export const PRESETS: ProviderPreset[] = [
  {
    id: 'ai-bridge-gateway',
    name: 'Gateway local Parallax',
    kind: 'openai',
    baseUrl: '',
    requiresKey: true,
    description: 'Roteia os modelos configurados no gateway local do Parallax.',
    browserSupport: 'no',
    defaults: { includeUsage: true, maxTokensParam: 'none' },
    models: [],
    builtIn: false,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    requiresKey: true,
    description: 'Modelos Claude pela API da Anthropic.',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    browserSupport: 'yes',
    defaults: { thinking: true, effort: '', refusalFallback: true },
    models: CLAUDE_MODELS,
    builtIn: true,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
    description: 'Modelos GPT e da série o pela API da OpenAI.',
    keyUrl: 'https://platform.openai.com/api-keys',
    browserSupport: 'yes',
    defaults: {
      includeUsage: true,
      maxTokensParam: 'none',
      modelFilter: '^(?!.*(audio|realtime|transcribe|tts|image|embedding|moderation|search|instruct|codex))(gpt-|o\\d|chatgpt-)',
    },
    builtIn: true,
  },
  {
    id: 'chatgpt',
    name: 'Plano ChatGPT',
    kind: 'chatgpt',
    baseUrl: 'https://api.openai.com/v1',
    requiresKey: false,
    description: 'Use seu plano ChatGPT Plus ou Pro em vez de uma chave de API (aplicativo desktop ou versão web local).',
    browserSupport: 'no',
    defaults: { thinking: true },
    builtIn: true,
  },
  {
    id: 'claude-code',
    name: 'Plano Claude',
    kind: 'claude-code',
    baseUrl: '',
    requiresKey: false,
    description: 'Roda o Claude Code instalado nesta máquina com o login da sua própria assinatura. Sem chave.',
    browserSupport: 'no',
    models: [
      { id: 'fable', label: 'Fable (assinatura)' },
      { id: 'opus', label: 'Opus (assinatura)' },
      { id: 'sonnet', label: 'Sonnet (assinatura)' },
      { id: 'haiku', label: 'Haiku (assinatura)' }
    ],
    builtIn: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    kind: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresKey: true,
    description: "Modelos Gemini pelo endpoint compatível com OpenAI do Google.",
    keyUrl: 'https://aistudio.google.com/apikey',
    browserSupport: 'unknown',
    defaults: { includeUsage: true, maxTokensParam: 'none', modelFilter: '^(?!.*(embedding|tts|image|aqa|imagen|veo))gemini' },
    builtIn: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    description: 'Centenas de modelos de vários laboratórios com uma única chave.',
    keyUrl: 'https://openrouter.ai/keys',
    browserSupport: 'yes',
    defaults: { includeUsage: true, maxTokensParam: 'none' },
  },
  {
    id: 'groq',
    name: 'Groq',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresKey: true,
    description: 'Inferência muito rápida para modelos de pesos abertos.',
    keyUrl: 'https://console.groq.com/keys',
    browserSupport: 'unknown',
    defaults: { includeUsage: true, maxTokensParam: 'none' },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresKey: true,
    description: 'Modelos de conversa e raciocínio da DeepSeek.',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    browserSupport: 'unknown',
    defaults: { includeUsage: true, maxTokensParam: 'none' },
  },
  {
    id: 'mistral',
    name: 'Mistral',
    kind: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    requiresKey: true,
    description: 'Modelos Mistral e Codestral.',
    keyUrl: 'https://console.mistral.ai/api-keys',
    browserSupport: 'unknown',
    defaults: { includeUsage: false, maxTokensParam: 'none' },
  },
  {
    id: 'xai',
    name: 'xAI',
    kind: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    requiresKey: true,
    description: 'Modelos Grok.',
    keyUrl: 'https://console.x.ai',
    browserSupport: 'unknown',
    defaults: { includeUsage: true, maxTokensParam: 'none' },
  },
  {
    id: 'together',
    name: 'Together AI',
    kind: 'openai',
    baseUrl: 'https://api.together.xyz/v1',
    requiresKey: true,
    description: 'Modelos de pesos abertos hospedados pela Together.',
    keyUrl: 'https://api.together.ai/settings/api-keys',
    browserSupport: 'unknown',
    defaults: { includeUsage: false, maxTokensParam: 'none' },
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    kind: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    requiresKey: false,
    description: 'Modelos rodando neste computador com Ollama.',
    browserSupport: 'no',
    defaults: { includeUsage: false, maxTokensParam: 'none' },
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (local)',
    kind: 'openai',
    baseUrl: 'http://localhost:1234/v1',
    requiresKey: false,
    description: "Modelos servidos pelo servidor local do LM Studio.",
    browserSupport: 'no',
    defaults: { includeUsage: false, maxTokensParam: 'none' },
  },
  {
    id: 'custom-openai',
    name: 'Personalizado (compatível com OpenAI)',
    kind: 'openai',
    baseUrl: '',
    requiresKey: true,
    description: 'Qualquer servidor que fale a API de chat completions da OpenAI.',
    browserSupport: 'unknown',
    defaults: { includeUsage: false, maxTokensParam: 'none' },
  },
  {
    id: 'custom-anthropic',
    name: 'Personalizado (compatível com Anthropic)',
    kind: 'anthropic',
    baseUrl: '',
    requiresKey: true,
    description: 'Um proxy ou gateway que fale a API Messages da Anthropic.',
    browserSupport: 'unknown',
    defaults: { thinking: true, effort: '', refusalFallback: false },
  },
]

export const DEMO_MODELS: ModelInfo[] = [
  { id: 'demo-concise', label: 'Demo · Conciso' },
  { id: 'demo-thorough', label: 'Demo · Minucioso' },
  { id: 'demo-skeptic', label: 'Demo · Cético' },
]

export function demoProvider(): ProviderConfig {
  return {
    id: DEMO_PROVIDER_ID,
    name: 'Demo (simulado)',
    kind: 'demo',
    baseUrl: '',
    enabled: true,
    requiresKey: false,
    models: DEMO_MODELS,
    presetId: 'demo',
  }
}

export function providerFromPreset(preset: ProviderPreset, id: string): ProviderConfig {
  return {
    id,
    name: preset.name,
    kind: preset.kind,
    baseUrl: preset.baseUrl,
    enabled: true,
    requiresKey: preset.requiresKey,
    models: preset.models ? preset.models.map((m) => ({ ...m })) : [],
    presetId: preset.id,
    ...preset.defaults,
  }
}

/** Presets offered in Settings. ChatGPT plan is listed everywhere; on the static website its panel explains how to get it. */
export function availablePresets(): ProviderPreset[] {
  return PRESETS.filter((preset) => preset.id !== 'ai-bridge-gateway')
}

export function defaultProviders(): ProviderConfig[] {
  return availablePresets()
    .filter((p) => p.builtIn)
    .map((p) => providerFromPreset(p, p.id))
}

export function presetFor(provider: ProviderConfig): ProviderPreset | undefined {
  return PRESETS.find((p) => p.id === provider.presetId)
}

/** Colors that make each provider recognizable in mixed views. */
const PROVIDER_COLORS: Record<string, string> = {
  anthropic: '#d97757',
  openai: '#10a37f',
  chatgpt: '#0d9488',
  gemini: '#4285f4',
  openrouter: '#7c5cff',
  groq: '#f55036',
  deepseek: '#4d6bfe',
  mistral: '#fa520f',
  xai: '#9ca3af',
  together: '#0f6fff',
  ollama: '#a3a3a3',
  lmstudio: '#6366f1',
}

const DEMO_COLORS: Record<string, string> = {
  'demo-concise': '#14b8a6',
  'demo-thorough': '#8b5cf6',
  'demo-skeptic': '#f59e0b',
}

export const PALETTE = ['#d97757', '#10a37f', '#4285f4', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#ef4444', '#6366f1']

export function colorFor(provider: ProviderConfig | undefined, modelId: string, taken: string[] = []): string {
  const preferred = DEMO_COLORS[modelId] ?? (provider?.presetId ? PROVIDER_COLORS[provider.presetId] : undefined)
  if (preferred && !taken.includes(preferred)) return preferred
  return PALETTE.find((c) => !taken.includes(c)) ?? preferred ?? PALETTE[taken.length % PALETTE.length]
}

/** The provider an installed AI CLI becomes. Its model "default" lets the CLI pick its own. */
export function cliProvider(info: Pick<CliAgentInfo, 'id' | 'name'>): ProviderConfig {
  return {
    id: `cli-${info.id}`,
    name: `${info.name} (CLI)`,
    kind: 'cli-agent',
    baseUrl: '',
    enabled: true,
    requiresKey: false,
    models: [{ id: 'default', label: `${info.name} · modelo padrão da CLI` }],
    cliId: info.id,
  }
}
