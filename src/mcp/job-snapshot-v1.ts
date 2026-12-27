import type { AnyJob } from './jobs'

/** Read-only projection. Never returns prompts, response text, errors or delivery flags. */
export function jobSnapshotV1(job: AnyJob, offset = 0, limit = 25) {
  const start = Math.max(0, Math.trunc(offset))
  const count = Math.min(100, Math.max(1, Math.trunc(limit)))
  const items = job.kind === 'ask' ? job.replies : job.turns
  const page = items.slice(start, start + count).map(item => ({
    ref: item.ref.slice(0, 320),
    name: item.name.slice(0, 200),
    status: item.status,
    chars: item.text.length,
    ...('round' in item ? { round: item.round } : {}),
  }))
  return {
    schema: 'job_snapshot_v1' as const,
    job_id: job.id,
    kind: job.kind,
    created_at: job.createdAt,
    finished_at: job.finishedAt ?? null,
    finished: job.finished,
    total_items: items.length,
    offset: start,
    items: page,
    next_offset: start + page.length < items.length ? start + page.length : null,
  }
}
