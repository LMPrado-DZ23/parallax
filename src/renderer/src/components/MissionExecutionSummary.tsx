type RecordValue = Record<string, unknown>

const record = (value: unknown): RecordValue | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : null

/** Only show counts actually returned by the runtime. */
export function executionSummary(value: unknown) {
  const job = record(record(value)?.job)
  if (!job || typeof job.job_id !== 'string' || typeof job.status !== 'string') return null
  const dag = record(job.dag)
  const count = (key: string) => typeof dag?.[key] === 'number' && Number.isSafeInteger(dag[key]) && Number(dag[key]) >= 0 ? Number(dag[key]) : null
  const total = count('nodes')
  const done = count('done')
  return {
    id: job.job_id, status: job.status, persisted: job.persisted === true,
    progress: total !== null && total > 0 && done !== null && done <= total
      ? {total, done, failed: count('failed'), running: count('running'), pending: count('pending'), uncertain: count('uncertain'), deadLetter: count('dead_letter')}
      : null,
  }
}

export function MissionExecutionSummary({ value }: { value: unknown }) {
  const summary = executionSummary(value)
  if (!summary) return null
  return <div className="runtime-execution-summary">
    <p><strong>Execução</strong> {summary.status} · <code>{summary.id}</code></p>
    {summary.persisted && <p>Estado recuperado do armazenamento local.</p>}
    {summary.progress && <>
      <progress aria-label="Tarefas concluídas" value={summary.progress.done} max={summary.progress.total} />
      <p>{summary.progress.done}/{summary.progress.total} tarefas concluídas
        {summary.progress.failed !== null && ` · ${summary.progress.failed} falhas`}
        {summary.progress.running !== null && ` · ${summary.progress.running} em execução`}
        {!!summary.progress.uncertain && ` · ${summary.progress.uncertain} incertas`}
        {!!summary.progress.deadLetter && ` · ${summary.progress.deadLetter} em fila de falhas`}
      </p>
    </>}
  </div>
}
