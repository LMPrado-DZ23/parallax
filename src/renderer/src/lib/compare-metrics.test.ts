import { describe, expect, it } from 'vitest'
import { metricWinner } from './compare-metrics'

describe('metricWinner', () => {
  it('requires two valid measurements for the same metric', () => {
    expect(metricWinner([{ id: 'a', value: 10 }, { id: 'b', value: undefined }], 'min')).toBeUndefined()
    expect(metricWinner([{ id: 'a', value: NaN }, { id: 'b', value: -1 }], 'max')).toBeUndefined()
  })

  it('selects the fastest or longest measured reply', () => {
    const values = [{ id: 'a', value: 20 }, { id: 'b', value: 10 }, { id: 'c', value: Infinity }]
    expect(metricWinner(values, 'min')).toBe('b')
    expect(metricWinner(values, 'max')).toBe('a')
  })

  it('does not award an arbitrary winner on ties', () => {
    expect(metricWinner([{ id: 'a', value: 0 }, { id: 'b', value: 0 }], 'min')).toBeUndefined()
  })
})
