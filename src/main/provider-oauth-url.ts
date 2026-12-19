const AUTHORIZE_ENDPOINTS: Record<string, string> = {
  codex: 'https://auth.openai.com/oauth/authorize',
  claude: 'https://console.anthropic.com/oauth/authorize',
  gemini: 'https://accounts.google.com/o/oauth2/v2/auth',
}

export function validateProviderAuthorizeUrl(source: string, rawUrl: string): string {
  const expected = AUTHORIZE_ENDPOINTS[source]
  if (!expected) throw new Error('Fonte OAuth não autorizada.')
  const target = new URL(rawUrl)
  const endpoint = new URL(expected)
  if (target.protocol !== 'https:' || target.origin !== endpoint.origin || target.pathname !== endpoint.pathname
    || target.username || target.password || target.hash) {
    throw new Error('O endpoint de autorização OAuth não corresponde ao provedor selecionado.')
  }
  for (const key of ['client_id', 'redirect_uri', 'response_type', 'state', 'code_challenge', 'code_challenge_method']) {
    if (!target.searchParams.get(key)) throw new Error(`O fluxo OAuth não contém o parâmetro obrigatório ${key}.`)
  }
  if (target.searchParams.get('response_type') !== 'code' || target.searchParams.get('code_challenge_method') !== 'S256') {
    throw new Error('O endpoint OAuth não solicitou Authorization Code com PKCE S256.')
  }
  const redirect = new URL(target.searchParams.get('redirect_uri')!)
  if (!['127.0.0.1', 'localhost'].includes(redirect.hostname) || redirect.protocol !== 'http:') {
    throw new Error('O callback OAuth precisa usar HTTP em localhost.')
  }
  return target.href
}
