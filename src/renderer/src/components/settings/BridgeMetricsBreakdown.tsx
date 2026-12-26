import { bridgeMetricRows } from './bridge-metrics-breakdown'

export function BridgeMetricsBreakdown({ metrics }: { metrics: unknown }) {
  const data = metrics && typeof metrics === 'object' ? metrics as Record<string, unknown> : {}
  return <div className="mt-3 grid gap-3 sm:grid-cols-3">
    {([['by_provider', 'Por provedor'], ['by_model', 'Por modelo'], ['by_path', 'Por rota']] as const).map(([key, title]) => {
      const rows = bridgeMetricRows(data[key])
      return <section key={key} aria-label={title} className="min-w-0 border-t border-line pt-2 text-xs">
        <h4 className="font-medium">{title}</h4>
        {rows.length ? <ul className="mt-1 space-y-1">{rows.map(row =>
          <li key={row.label} className="flex justify-between gap-2">
            <span className="break-all text-muted">{row.label}</span><span>{row.count}</span>
          </li>)}</ul> : <p className="mt-1 text-muted">Sem dados disponíveis.</p>}
      </section>
    })}
  </div>
}
