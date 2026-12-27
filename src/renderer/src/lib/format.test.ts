import { describe, expect, it } from 'vitest'
import { metricParts } from './format'

describe('metricParts', () => {
  it('shows the identifier reported by the provider alongside message metrics', () => {
    expect(metricParts({ totalMs: 2000, outputTokens: 10, servedBy: 'provider/model-v2' })).toEqual([
      '2.0 s no total',
      '10 tokens',
      '5 tok/s',
      'Identificador informado pelo provedor: provider/model-v2',
    ])
  })

  it('omits the identifier when the provider did not supply one', () => {
    expect(metricParts(undefined)).toEqual([])
    expect(metricParts({ totalMs: 500 })).toEqual(['500 ms no total'])
    expect(metricParts({ servedBy: '  ' })).toEqual([])
  })
})
