import { describe, expect, it } from 'vitest'
import { dz23ProviderVerificationConsent, runDz23ProviderVerificationAfterConsent, validateDz23ProviderVerificationRequest } from './dz23-provider-verification-consent'

const request = {providerId:'openai',model:'fixture-model',baseURL:'https://api.openai.com/v1',
  inputPricePerMillionUsd:1,outputPricePerMillionUsd:2}

describe('DZ23 provider verification consent', () => {
  it('rejects control characters in model IDs before displaying consent', () => {
    for (const code of [0, 10, 31, 127, 159]) {
      expect(() => validateDz23ProviderVerificationRequest({...request, model: `model${String.fromCodePoint(code)}name`}))
        .toThrow('required')
    }
  })

  it('validates a closed request and renders the exact endpoint, prices, and estimate caveat', () => {
    const checked = validateDz23ProviderVerificationRequest(request)
    const disclosure = dz23ProviderVerificationConsent(checked)
    expect(disclosure.message).toContain('openai:fixture-model')
    expect(disclosure.detail).toContain('https://api.openai.com/v1/chat/completions')
    expect(disclosure.detail).toContain('entrada US$ 1/1M tokens; saída US$ 2/1M tokens')
    expect(disclosure.detail).toContain('US$ 0.00026600')
    expect(disclosure.detail).toContain('Não limita a fatura do provedor')
    expect(disclosure.detail).toContain('não faz retry automático')
  })

  it('rejects renderer claims of prior consent, unsupported providers, and non-canonical or complete endpoints', () => {
    expect(() => validateDz23ProviderVerificationRequest({...request,confirmBillable:true})).toThrow('required')
    expect(() => validateDz23ProviderVerificationRequest({...request,providerId:'unknown'})).toThrow('supported provider')
    expect(() => validateDz23ProviderVerificationRequest({...request,baseURL:'http://api.openai.com/v1'})).toThrow('canonical HTTPS')
    expect(() => validateDz23ProviderVerificationRequest({...request,baseURL:'https://api.openai.com/v1/chat/completions'})).toThrow('generation endpoint')
    expect(() => validateDz23ProviderVerificationRequest({...request,baseURL:'https://user:password@api.openai.com/v1'})).toThrow('canonical HTTPS')
    expect(() => validateDz23ProviderVerificationRequest({...request,extra:'ignored'})).toThrow('required')
  })

  it('allows a declared zero-price model but discloses that the invoice is not bounded', () => {
    const checked = validateDz23ProviderVerificationRequest({...request,inputPricePerMillionUsd:0,outputPricePerMillionUsd:0})
    const disclosure = dz23ProviderVerificationConsent(checked)
    expect(disclosure.detail).toContain('Estimativa ilustrativa para 10 tokens de entrada e até 128 de saída: US$ 0.00000000')
    expect(disclosure.detail).toContain('Não limita a fatura do provedor')
  })

  it('recognizes the OAuth-capable Gemini Platform endpoint used by the DZ23 runtime', () => {
    const vertex = validateDz23ProviderVerificationRequest({...request,
      providerId:'gemini_vertex', model:'google/gemini-3.5-flash',
      baseURL:'https://aiplatform.googleapis.com/v1/projects/fixture-project-12345/locations/global/endpoints/openapi'})
    expect(dz23ProviderVerificationConsent(vertex).detail).toContain(
      'https://aiplatform.googleapis.com/v1/projects/fixture-project-12345/locations/global/endpoints/openapi/chat/completions')
  })

  it('rejects the Gemini Vertex project template before opening consent or touching credentials', () => {
    expect(() => validateDz23ProviderVerificationRequest({...request,
      providerId:'gemini_vertex', model:'google/gemini-3.5-flash',
      baseURL:'https://aiplatform.googleapis.com/v1/projects/PROJECT_ID/locations/global/endpoints/openapi'}))
      .toThrow(/Replace PROJECT_ID/)
  })

  it('performs no verification when the native confirmation is cancelled', async () => {
    let executions = 0
    const result = await runDz23ProviderVerificationAfterConsent(request, async disclosure => {
      expect(disclosure.message).toContain('openai:fixture-model')
      return false
    }, async () => { executions++; return {ok:true} })
    expect(result).toEqual({status:'cancelled'})
    expect(executions).toBe(0)
  })

  it('executes exactly once with the validated request after explicit confirmation', async () => {
    let executions = 0
    const result = await runDz23ProviderVerificationAfterConsent({...request,baseURL:'https://api.openai.com/v1/'}, async disclosure => {
      expect(disclosure.detail).toContain('https://api.openai.com/v1/chat/completions')
      return true
    }, async approved => {
      executions++
      expect(approved).toEqual(request)
      return {latencyMs:12}
    })
    expect(result).toEqual({status:'verified',result:{latencyMs:12}})
    expect(executions).toBe(1)
  })
})
