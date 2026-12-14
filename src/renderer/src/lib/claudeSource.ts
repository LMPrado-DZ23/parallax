// Turns the CLI's own auth report into the label the card shows.
export function credentialSourceLabel(authMethod?: string, apiKeySource?: string): string {
  if (!authMethod) return 'desconhecida'
  const method = authMethod.toLowerCase()
  if (method === 'api_key' || method === 'apikey') {
    return apiKeySource ? `Chave de API (${apiKeySource})` : 'Chave de API'
  }
  // "claude.ai" is what the CLI reports for a subscription login.
  if (method === 'claude.ai' || method === 'claudeai' || method === 'oauth_token' || method === 'subscription') {
    return 'Assinatura Claude'
  }
  return authMethod
}

/** True when the CLI is billing an API key instead of the plan. */
export function isApiKeySource(authMethod?: string): boolean {
  const method = (authMethod ?? '').toLowerCase()
  return method === 'api_key' || method === 'apikey'
}
