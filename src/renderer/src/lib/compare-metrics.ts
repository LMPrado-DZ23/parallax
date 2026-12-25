/** Select a unique winner only when at least two completed replies report a valid metric. */
export function metricWinner(
  entries: { id: string; value: number | undefined }[],
  direction: 'min' | 'max',
): string | undefined {
  const measured = entries.filter((entry): entry is { id: string; value: number } =>
    typeof entry.value === 'number' && Number.isFinite(entry.value) && entry.value >= 0,
  )
  if (measured.length < 2) return undefined
  const best = measured.reduce((a, b) =>
    (direction === 'min' ? b.value < a.value : b.value > a.value) ? b : a,
  )
  return measured.filter((entry) => entry.value === best.value).length === 1 ? best.id : undefined
}
