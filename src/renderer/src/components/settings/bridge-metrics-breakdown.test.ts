import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { bridgeMetricRows } from './bridge-metrics-breakdown'
import { BridgeMetricsBreakdown } from './BridgeMetricsBreakdown'

describe('gateway metrics breakdown', () => {
  it('orders counts and bounds the displayed rows', () => {
    expect(bridgeMetricRows({ beta: 2, alpha: 2, gamma: 8 }, 2)).toEqual([
      { label: 'gamma', count: 8 }, { label: 'alpha', count: 2 },
    ])
    expect(bridgeMetricRows({ x: 1 }, 0)).toEqual([])
  })
  it('ignores malformed counts and unsupported maps', () => {
    expect(bridgeMetricRows(null)).toEqual([])
    expect(bridgeMetricRows([1, 2])).toEqual([])
    expect(bridgeMetricRows({ ok: 0, bad: -1, fraction: 1.5, text: '3', infinite: Infinity }))
      .toEqual([{ label: 'ok', count: 0 }])
  })
  it('renders provider, model and route data with escaped labels and empty states', () => {
    const html = renderToStaticMarkup(createElement(BridgeMetricsBreakdown, {
      metrics: { by_provider: { '<provider>': 4 }, by_model: { 'model-a': 3 }, by_path: {} },
    }))
    expect(html).toContain('&lt;provider&gt;')
    expect(html).toContain('model-a')
    expect(html).toContain('Por rota')
    expect(html).toContain('Sem dados disponíveis.')
    expect(html).not.toContain('<provider>')
  })
})
