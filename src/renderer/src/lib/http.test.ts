import { describe, expect, it } from 'vitest'
import { describeHttpError } from './http'

function response(body: unknown, status: number, statusText = ''): Response {
  return new Response(JSON.stringify(body), { status, statusText, headers: { 'content-type': 'application/json' } })
}

describe('describeHttpError', () => {
  it('mostra o reason que o Google põe em error.details', async () => {
    const message = await describeHttpError(
      response(
        {
          error: {
            code: 403,
            message: 'Agent Platform API has not been used in project x before or it is disabled.',
            status: 'PERMISSION_DENIED',
            details: [{ reason: 'SERVICE_DISABLED' }, { reason: 'SERVICE_DISABLED' }]
          }
        },
        403
      )
    )
    expect(message).toContain('O provedor rejeitou a chave de API')
    expect(message).toContain('Agent Platform API')
    expect(message).toContain('[SERVICE_DISABLED]')
    // Motivos repetidos não se acumulam.
    expect(message.match(/SERVICE_DISABLED/g)).toHaveLength(1)
  })

  it('mantém a mensagem simples quando não há details', async () => {
    const message = await describeHttpError(
      response({ error: { code: 400, message: 'Request contains an invalid argument.' } }, 400)
    )
    expect(message).toContain('A requisição falhou (400)')
    expect(message).toContain('Request contains an invalid argument.')
    expect(message).not.toContain('[')
  })

  it('cai para o texto cru quando o corpo não é JSON', async () => {
    const raw = new Response('upstream exploded', { status: 502, statusText: 'Bad Gateway' })
    const message = await describeHttpError(raw)
    expect(message).toContain('502 Bad Gateway')
    expect(message).toContain('upstream exploded')
  })

  it('mostra provedor e motivo real do 429 do OpenRouter', async () => {
    const message = await describeHttpError(
      response(
        {
          error: {
            message: 'Provider returned error',
            code: 429,
            metadata: {
              raw: 'z-ai/glm-5.3:free is temporarily rate-limited upstream. Please retry shortly.',
              provider_name: 'Z.AI'
            }
          }
        },
        429
      )
    )
    expect(message).toContain('Provider returned error')
    expect(message).toContain('[provedor: Z.AI]')
    expect(message).toContain('rate-limited upstream')
    expect(message).toContain('limite de requisições')
  })
})
