import { afterEach, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dz23MissionIntentStore } from './dz23-mission-intent-store'

const roots:string[]=[]
afterEach(async()=>{ await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true}))) })
it('resumes a recovered receipt regardless of hexadecimal casing',async()=>{
  const root=await mkdtemp(join(tmpdir(),'parallax-lineage-')); roots.push(root)
  const open=()=>new Dz23MissionIntentStore(root,'parallax-0123456789abcdef0123456789abcdef')
  const hash='a'.repeat(64), job='job-abcdef01-2345-4678-9abc-def012345678'
  const alias=job.toUpperCase()
  await open().prepare('lineage',hash)
  await open().admit('lineage',hash,job,'failed')
  await open().beginResume('lineage',hash,alias)
  await open().finishResume('lineage',hash,alias,null)
  expect(await open().get('lineage')).toMatchObject({job_id:job,job_status:'failed'})
  await open().beginResume('lineage',hash,job)
  await open().finishResume('lineage',hash,alias,{job_id:`job-${'2'.repeat(36)}`,job_status:'queued'})
  expect(await open().get('lineage')).toMatchObject({root_job_id:job,previous_job_id:job,resume_generation:1})
})
it('persists successive receipt lineage and rejects stale or duplicate transitions',async()=>{
  const root=await mkdtemp(join(tmpdir(),'parallax-lineage-')); roots.push(root)
  const project='parallax-0123456789abcdef0123456789abcdef'
  const hash='a'.repeat(64), mission='lineage'
  const jobs=['1','2','3'].map(c=>`job-${c.repeat(36)}`)
  const open=()=>new Dz23MissionIntentStore(root,project)
  await open().prepare(mission,hash)
  await open().admit(mission,hash,jobs[0],'queued')
  await open().beginResume(mission,hash,jobs[0])
  await open().finishResume(mission,hash,jobs[0],{job_id:jobs[1],job_status:'queued'})
  await open().beginResume(mission,hash,jobs[1])
  await expect(open().finishResume(mission,hash,jobs[0],null)).rejects.toThrow(/changed/)
  await open().finishResume(mission,hash,jobs[1],{job_id:jobs[2],job_status:'queued'})
  expect(await open().get(mission)).toMatchObject({job_id:jobs[2],root_job_id:jobs[0],
    previous_job_id:jobs[1],resume_generation:2})
  await expect(open().beginResume(mission,hash,jobs[1])).rejects.toThrow(/changed/)
})
