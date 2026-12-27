import type { ProviderConfig } from './types'

/** Codex Desktop has no renderer bridge contract yet. ChatGPT providers are inference routes only. */
export function codexInferenceProviders(providers: ProviderConfig[]): ProviderConfig[] {
  return providers.filter((provider) => provider.kind === 'chatgpt' || provider.kind === 'openai')
}

export function codexDestinationState(): { label: string; canConnect: boolean } {
  return { label: 'Integração desktop indisponível', canConnect: false }
}
