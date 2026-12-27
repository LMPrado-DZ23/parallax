import { describe, expect, it } from 'vitest'
import type { AnyJob } from './jobs'
import { jobSnapshotV1 } from './job-snapshot-v1'

describe('job_snapshot_v1', () => {
  it('projects bounded metadata without modifying delivery or exposing content', () => {
    const replies = Array.from({length: 120}, (_, i) => ({
      ref: 'r'.repeat(400), name: 'n'.repeat(300), status: 'done' as const,
      text: 'private answer', error: 'private error', delivered: i % 2 === 0,
    }))
    const before = structuredClone(replies)
    const job = {id:'job', kind:'ask', createdAt:1, finished:true, finishedAt:2, replies} as unknown as AnyJob
    const first = jobSnapshotV1(job, 0, 1000)
    expect(first.items).toHaveLength(100)
    expect(first.next_offset).toBe(100)
    expect(first.items[0].ref).toHaveLength(320)
    expect(first.items[0].name).toHaveLength(200)
    expect(JSON.stringify(first)).not.toContain('private')
    expect(jobSnapshotV1(job, 100, 25)).toMatchObject({total_items:120, next_offset:null})
    expect(jobSnapshotV1(job, 999, 1).items).toEqual([])
    expect(replies).toEqual(before)
  })

  it('includes rounds for discussion turns without changing them', () => {
    const turns = [{ref:'a',name:'A',status:'running',text:'partial',round:2,delivered:false}]
    const job = {id:'group',kind:'group',createdAt:1,finished:false,turns} as unknown as AnyJob
    expect(jobSnapshotV1(job).items).toEqual([{ref:'a',name:'A',status:'running',chars:7,round:2}])
    expect(turns[0].delivered).toBe(false)
  })
})
