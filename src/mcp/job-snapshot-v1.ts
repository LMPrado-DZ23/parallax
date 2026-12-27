import type { AnyJob } from './jobs'
import { z } from 'zod'

export const snapshotV1Schema = {
  schema: z.literal('job_snapshot_v1'), job_id: z.string().uuid(), kind: z.enum(['ask', 'group']),
  created_at: z.number(), finished_at: z.number().nullable(), finished: z.boolean(),
  outcome: z.enum(['running', 'succeeded', 'partial', 'failed', 'stopped']),
  total_items: z.number().int().nonnegative(), planned_items: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(), live: z.boolean(), has_more: z.boolean(),
  items: z.array(z.object({ ref: z.string(), name: z.string(),
    status: z.enum(['running', 'done', 'refused', 'error', 'stopped']), chars: z.number().int().nonnegative(),
    round: z.number().int().positive().optional() })).max(100),
  next_offset: z.number().int().nonnegative().nullable(),
}

function boundedText(value: string, length: number): string {
  const truncated = value.slice(0, length)
  const last = truncated.charCodeAt(truncated.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? truncated.slice(0, -1) : truncated
}

/** Read-only projection. Never returns prompts, response text, errors or delivery flags. */
export function jobSnapshotV1(job: AnyJob, offset = 0, limit = 25) {
  const start = Math.max(0, Math.trunc(offset))
  const count = Math.min(100, Math.max(1, Math.trunc(limit)))
  const items = job.kind === 'ask' ? job.replies : job.turns
  const page = items.slice(start, start + count).map(item => ({
    ref: boundedText(item.ref, 320),
    name: boundedText(item.name, 200),
    status: item.status,
    chars: item.text.length,
    ...('round' in item ? { round: item.round } : {}),
  }))
  const successes = items.filter(item => item.status === 'done').length
  const outcome = !job.finished ? 'running' : job.controller.signal.aborted || items.some(item => item.status === 'stopped')
    ? 'stopped' : successes === 0 ? 'failed' : successes < items.length || (job.kind === 'group' && !!job.endNote)
      ? 'partial' : 'succeeded'
  const next = start + page.length < items.length ? start + page.length : null
  return {
    schema: 'job_snapshot_v1' as const,
    job_id: job.id,
    kind: job.kind,
    created_at: job.createdAt,
    finished_at: job.finishedAt ?? null,
    finished: job.finished,
    outcome, planned_items: job.kind === 'group' ? job.totalTurns : items.length,
    live: !job.finished, has_more: next !== null,
    total_items: items.length,
    offset: start,
    items: page,
    next_offset: next,
  }
}
