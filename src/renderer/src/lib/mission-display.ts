/** Keep an unknown cost visibly distinct from a confirmed zero. */
export function formatRecordedCost(costUsd: number | null): string {
  return costUsd === null ? 'custo não informado' : `US$ ${costUsd.toFixed(4)} registrados`
}
