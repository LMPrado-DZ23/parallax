import {describe, expect, it} from 'vitest'
import {resolveMissionJobReceipt, shouldPollMission} from './mission-job-state'

const oldJob = `job-${'a'.repeat(36)}`
const newJob = `job-${'b'.repeat(36)}`

describe('mission job receipt resolution', () => {
  it('polls active and pausing jobs until a terminal or paused receipt arrives', () => {
    for (const status of ['queued','running','retry_wait','iteration_completed','pausing']) expect(shouldPollMission(status)).toBe(true)
    for (const status of ['paused','completed','awaiting_acceptance','failed','cancelled','resumed','unknown']) expect(shouldPollMission(status)).toBe(false)
  })
  it('follows multiple persisted resumptions to the latest job', () => {
    const latest = `job-${'c'.repeat(36)}`
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [
      {job_id:oldJob,status:'superseded',resumed_as:newJob},
      {job_id:newJob,status:'superseded',resumed_as:latest},
      {job_id:latest,status:'running'},
    ])).toEqual({jobId:latest,status:'running'})
  })

  it('keeps the original job pending when a later successor is missing', () => {
    const latest = `job-${'c'.repeat(36)}`
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [
      {job_id:oldJob,status:'superseded',resumed_as:newJob},
      {job_id:newJob,status:'superseded',resumed_as:latest},
    ])).toEqual({jobId:oldJob,status:'resumed',successorPending:latest})
  })

  it('rejects cyclic and duplicate receipt histories', () => {
    expect(resolveMissionJobReceipt(oldJob,'running',[
      {job_id:oldJob,status:'superseded',resumed_as:newJob},
      {job_id:newJob,status:'superseded',resumed_as:oldJob},
    ])).toBeNull()
    expect(resolveMissionJobReceipt(oldJob,'running',[
      {job_id:oldJob,status:'running'},{job_id:oldJob,status:'completed'},
    ])).toBeNull()
  })
  it('keeps pause pending while the persisted job is still running', () => {
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [{job_id: oldJob, status: 'running'}]))
      .toEqual({jobId: oldJob, status: 'pausing'})
  })

  it('accepts the persisted paused state', () => {
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [{job_id: oldJob, status: 'paused'}]))
      .toEqual({jobId: oldJob, status: 'paused'})
  })

  it('follows a successor job recorded in the same receipt set', () => {
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [
      {job_id: oldJob, status: 'superseded', resumed_as: newJob},
      {job_id: newJob, status: 'queued'},
    ])).toEqual({jobId: newJob, status: 'queued'})
  })

  it('marks an unavailable successor for reconciliation without claiming its state', () => {
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [{job_id: oldJob, status: 'superseded', resumed_as: newJob}]))
      .toEqual({jobId: oldJob, status: 'resumed', successorPending: newJob})
  })

  it('does not infer a job state when the receipt is absent', () => {
    expect(resolveMissionJobReceipt(oldJob, 'pausing', [])).toBeNull()
  })
})
