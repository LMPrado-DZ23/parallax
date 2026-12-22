import {afterEach, describe, expect, it, vi} from 'vitest'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'
import {Dz23MissionRuntimeSession} from './dz23-mission-runtime-session'

const sessions: Dz23MissionRuntimeSession[]=[]
const dirs:string[]=[]
async function setup() {
  const stateDir=await mkdtemp(resolve(tmpdir(),'dz23-memory-erase-session-')); dirs.push(stateDir)
  const session=new Dz23MissionRuntimeSession({projectId:'erase-session-test',stateDir,runtimeRoot:resolve(process.cwd(),'integrations/agents-runtime')})
  sessions.push(session)
  vi.spyOn(session as unknown as {ensureStarted:()=>Promise<void>},'ensureStarted').mockResolvedValue()
  return session
}
afterEach(async()=>{for(const session of sessions.splice(0)) await session.close(); for(const dir of dirs.splice(0)) await rm(dir,{recursive:true,force:true})})

describe('Dz23MissionRuntimeSession project memory erasure',()=>{
  it('requests a project-scoped preview and only confirms using its one-use challenge',async()=>{
    const session=await setup()
    const challenge='Z'.repeat(32)
    const call=vi.spyOn(session as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockImplementation(async(name)=>name==='memory_erase_preview'
        ? {scope:'project',challenge,expires_in_seconds:300,missions_checked:2,live_leases:0,active_jobs:0,orphaned_active_state:false,blocked:false,
          automatic_backups:'configured; will be validated and rewritten on confirmation',external_manual_backups:'NOT_VERIFIED'}
        : {erased:true,scope:'project',removed_entries:8,removed_missions:2,receipts_removed:1,usage_removed:3,
          expired_lease_records_removed:0,automatic_backups:{status:'rewritten',files_seen:2,files_rewritten:2},external_manual_backups:'NOT_VERIFIED'})
    await expect(session.previewMemoryErasure()).resolves.toMatchObject({scope:'project',missions_checked:2,blocked:false,challenge})
    await expect(session.confirmMemoryErasure(challenge)).resolves.toMatchObject({erased:true,scope:'project',automatic_backups:{files_rewritten:2}})
    expect(call).toHaveBeenNthCalledWith(1,'memory_erase_preview',{project_id:'erase-session-test'})
    expect(call).toHaveBeenNthCalledWith(2,'memory_erase_confirm',{project_id:'erase-session-test',challenge})
  })

  it('rejects malformed preview and confirmation data before another runtime call',async()=>{
    const session=await setup()
    const call=vi.spyOn(session as unknown as {call:(name:string,args:Record<string,unknown>)=>Promise<unknown>},'call')
      .mockResolvedValue({scope:'mission',challenge:'short',expires_in_seconds:300,missions_checked:0,live_leases:0,active_jobs:0,
        orphaned_active_state:false,blocked:false,automatic_backups:'none',external_manual_backups:'NOT_VERIFIED'})
    await expect(session.previewMemoryErasure()).rejects.toThrow(/invalid project memory erasure preview/)
    await expect(session.confirmMemoryErasure('bad')).rejects.toThrow(/Invalid project memory erasure challenge/)
    expect(call).toHaveBeenCalledTimes(1)
  })
})
