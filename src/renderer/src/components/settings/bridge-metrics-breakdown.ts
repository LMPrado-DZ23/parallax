export type BridgeMetricRow = { label: string; count: number }

/** Project the service's count maps into a bounded, deterministic display. */
export function bridgeMetricRows(value: unknown, limit = 10): BridgeMetricRow[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value)
    .filter(([label, count]) => label.length > 0 && label.length <= 200 &&
      typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
    .map(([label, count]) => ({ label, count: count as number }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, Math.max(0, Math.min(50, Number.isFinite(limit) ? Math.floor(limit) : 10)))
}
