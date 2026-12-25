import type { Dz23ProviderVerificationRequest } from '../shared/bridge'

const PROVIDER_PROTOCOLS: Readonly<Record<string, 'openai' | 'anthropic'>> = Object.freeze({
  openai: 'openai', anthropic: 'anthropic', gemini: 'openai', gemini_vertex: 'openai', openrouter: 'openai', groq: 'openai',
  deepseek: 'openai', mistral: 'openai', xai: 'openai', together: 'openai',
})

function containsControlCharacter(value: string): boolean {
  return Array.from(value).some(character => {
    const code = character.codePointAt(0)!
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f)
  })
}

export function validateDz23ProviderVerificationRequest(value: unknown): Dz23ProviderVerificationRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('A model verification request is invalid')
  const input = value as Record<string, unknown>
  if (Object.keys(input).some(key => !['providerId', 'model', 'baseURL', 'inputPricePerMillionUsd', 'outputPricePerMillionUsd'].includes(key))
      || typeof input.providerId !== 'string' || !Object.hasOwn(PROVIDER_PROTOCOLS, input.providerId)
      || typeof input.model !== 'string' || !input.model.trim() || input.model.length > 256 || containsControlCharacter(input.model)
      || typeof input.baseURL !== 'string' || input.baseURL.length > 1024
      || ![input.inputPricePerMillionUsd, input.outputPricePerMillionUsd].every(price => typeof price === 'number' && Number.isFinite(price) && price >= 0 && price <= 1_000_000)) {
    throw new TypeError('A supported provider, model, HTTPS URL and finite per-model rates are required')
  }
  let base: URL
  try { base = new URL(input.baseURL) } catch { throw new TypeError('Provider base URL is invalid') }
  const normalized = base.href.replace(/\/+$/, '')
  if (input.providerId === 'gemini_vertex' && /\/projects\/PROJECT_ID(?:\/|$)/.test(normalized)) {
    throw new TypeError('Replace PROJECT_ID with the Google Cloud project id before starting this request')
  }
  const endpointSuffix = PROVIDER_PROTOCOLS[input.providerId] === 'anthropic' ? '/messages' : '/chat/completions'
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash
      || normalized !== input.baseURL.replace(/\/+$/, '') || base.pathname.replace(/\/+$/, '').endsWith(endpointSuffix)) {
    throw new TypeError('Provider base URL must be canonical HTTPS without credentials or a full generation endpoint')
  }
  return {providerId: input.providerId, model: input.model, baseURL: normalized,
    inputPricePerMillionUsd: input.inputPricePerMillionUsd as number,
    outputPricePerMillionUsd: input.outputPricePerMillionUsd as number}
}

export function dz23ProviderVerificationConsent(request: Dz23ProviderVerificationRequest, maxOutputTokens=128): { message: string; detail: string } {
  if (!Number.isSafeInteger(maxOutputTokens)||maxOutputTokens<1||maxOutputTokens>512) throw new RangeError('Model verification output cap is invalid')
  const protocol = PROVIDER_PROTOCOLS[request.providerId]
  const endpoint = `${request.baseURL.replace(/\/+$/, '')}/${protocol === 'anthropic' ? 'messages' : 'chat/completions'}`
  const estimate = (10 * request.inputPricePerMillionUsd + maxOutputTokens * request.outputPricePerMillionUsd) / 1_000_000
  return {
    message: `Autorizar uma chamada real para verificar ${request.providerId}:${request.model}?`,
    detail: [
      `Endpoint: ${endpoint}`,
      `Tarifa informada: entrada US$ ${request.inputPricePerMillionUsd}/1M tokens; saída US$ ${request.outputPricePerMillionUsd}/1M tokens.`,
      `Estimativa ilustrativa para 10 tokens de entrada e até ${maxOutputTokens} de saída: US$ ${estimate.toFixed(8)}.`,
      'O limite de US$ 0,10/dia controla somente o custo calculado pelo DZ23 usando essas tarifas. Não limita a fatura do provedor; tarifa, tokens faturados ou encargos adicionais podem diferir. A verificação não faz retry automático.',
    ].join('\n'),
  }
}

export async function runDz23ProviderVerificationAfterConsent<T extends object>(value: unknown,
  showConsent: (disclosure: { message: string; detail: string }) => Promise<boolean>,
  execute: (request: Dz23ProviderVerificationRequest) => Promise<T>): Promise<{ status: 'cancelled' } | { status: 'verified'; result: T }> {
  const request = validateDz23ProviderVerificationRequest(value)
  const maxOutputTokens=value&&typeof value==='object'&&!Array.isArray(value)
    &&Number.isSafeInteger((value as Record<string,unknown>).max_output_tokens)
    ? Number((value as Record<string,unknown>).max_output_tokens):128
  const disclosure = dz23ProviderVerificationConsent(request,maxOutputTokens)
  if (!await showConsent(disclosure)) return {status: 'cancelled'}
  return {status: 'verified', result: await execute(request)}
}
