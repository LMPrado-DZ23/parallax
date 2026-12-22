import { describe, expect, it } from 'vitest'
import { formatRecordedCost } from './mission-display'

describe('formatRecordedCost', () => {
  it('labels unknown cost without implying zero', () => {
    expect(formatRecordedCost(null)).toBe('custo não informado')
  })

  it('keeps a confirmed zero distinct from unknown cost', () => {
    expect(formatRecordedCost(0)).toBe('US$ 0.0000 registrados')
  })
})
