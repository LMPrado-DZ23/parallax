import type { AuthSpec } from '../../../../shared/bridge'
import type { ProviderConfig } from '../types'

/** Selects provider-specific auth while keeping OAuth credentials keyed by connector preset. */
export function authForProvider(provider: ProviderConfig): AuthSpec | undefined {
  if (provider.presetId === 'ai-bridge-gateway') {
    return { providerId: provider.id, header: 'authorization', prefix: 'Bearer ', source: 'providerBridge' }
  }
  if (provider.oauth) {
    // OAuth connections belong to their registered preset, while duplicated
    // providers have a unique runtime id (for example gemini-abc123).
    return { providerId: provider.presetId ?? provider.id, header: 'authorization', prefix: 'Bearer ', source: 'oauth' }
  }
  return provider.requiresKey ? { providerId: provider.id, header: 'authorization', prefix: 'Bearer ' } : undefined
}
