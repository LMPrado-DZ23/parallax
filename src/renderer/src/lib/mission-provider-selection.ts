import { PRESETS } from './providers/presets'
import type { ProviderConfig } from './types'
import type { Dz23ProviderMissionTargetRequest } from '../../../shared/bridge'

export const MISSION_PROVIDER_IDS = ['openai', 'anthropic', 'gemini', 'gemini_vertex', 'openrouter', 'groq', 'deepseek', 'mistral', 'xai', 'together'] as const

/** Reset destination-specific fields when changing providers. Credentials and rates never carry over. */
export function selectMissionProvider(providerId: string, providers: ProviderConfig[]): Dz23ProviderMissionTargetRequest {
  if (!MISSION_PROVIDER_IDS.some(id => id === providerId)) throw new TypeError('Provedor de missão não suportado.')
  const configured = providers.find(provider => provider.id === providerId && provider.enabled)
  const preset = PRESETS.find(item => item.id === providerId)
  const rawBaseURL = configured?.baseUrl || preset?.baseUrl || ''
  const baseURL = providerId === 'anthropic' && /^https:\/\/api\.anthropic\.com\/?$/.test(rawBaseURL)
    ? 'https://api.anthropic.com/v1' : rawBaseURL
  return {
    providerId, baseURL, model: configured?.models.find(model => !model.hidden)?.id ?? '',
    authSource: configured?.oauth ? 'oauth' : 'key',
    inputPricePerMillionUsd: 0, outputPricePerMillionUsd: 0,
  }
}
