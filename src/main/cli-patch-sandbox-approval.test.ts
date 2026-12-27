import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { CliPatchPreparations } from './cli-patch-preparations'
import { approvePreparedCliPatch } from './cli-patch-sandbox-approval'

const patch='--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-before\n+after\n'
const sha=createHash('sha256').update(patch,'utf8').digest('hex')
const binding={projectId:'project-a',workspacePath:'C:/workspace',missionId:'cli-patch-12345678',patchSha256:sha,patch}
function setup(){
  const preparations=new CliPatchPreparations(()=>1000)
  preparations.remember({...binding,head:'b'.repeat(40)})
  return preparations
}

describe('approvePreparedCliPatch',()=>{
  it('requires consent, rechecks the same head, and consumes only after issuing the matching runtime approval',async()=>{
    const preparations=setup()
    const calls:string[]=[]
    const result=await approvePreparedCliPatch(preparations,binding,{
      isWorkspaceCurrent:()=>true,
      readCurrentHead:async()=>{calls.push('snapshot');return 'b'.repeat(40)},
      confirm:async()=>{calls.push('owner-consent');return true},
      issue:async head=>{calls.push(`runtime-approval:${head}`);return 'approval-token'}
    })
    expect(result).toEqual({status:'approved',value:'approval-token'})
    expect(calls).toEqual(['snapshot','owner-consent','snapshot',`runtime-approval:${'b'.repeat(40)}`])
    expect(preparations.verify(binding)).toBeUndefined()
  })

  it('does not dispatch or consume when the owner declines',async()=>{
    const preparations=setup()
    const issue=vi.fn()
    const result=await approvePreparedCliPatch(preparations,binding,{
      isWorkspaceCurrent:()=>true,readCurrentHead:async()=> 'b'.repeat(40),confirm:async()=>false,issue
    })
    expect(result).toEqual({status:'owner_declined'})
    expect(issue).not.toHaveBeenCalled()
    expect(preparations.verify(binding)).toBeDefined()
  })

  it('rejects stale HEAD before consent and if it changes while consent is open',async()=>{
    const before=setup()
    const confirmBefore=vi.fn(async()=>true)
    await expect(approvePreparedCliPatch(before,binding,{isWorkspaceCurrent:()=>true,readCurrentHead:async()=> 'c'.repeat(40),
      confirm:confirmBefore,issue:async()=> 'unused'})).rejects.toThrow(/HEAD changed before owner approval/)
    expect(confirmBefore).not.toHaveBeenCalled()

    const during=setup()
    const readCurrentHead=vi.fn().mockResolvedValueOnce('b'.repeat(40)).mockResolvedValueOnce('c'.repeat(40))
    const issue=vi.fn()
    await expect(approvePreparedCliPatch(during,binding,{isWorkspaceCurrent:()=>true,readCurrentHead,
      confirm:async()=>true,issue})).rejects.toThrow(/HEAD changed during owner approval/)
    expect(issue).not.toHaveBeenCalled()
    expect(during.verify(binding)).toBeDefined()
  })

  it('reserves the one-use preparation before runtime dispatch, even when dispatch fails',async()=>{
    const preparations=setup()
    await expect(approvePreparedCliPatch(preparations,binding,{isWorkspaceCurrent:()=>true,readCurrentHead:async()=> 'b'.repeat(40),
      confirm:async()=>true,issue:async()=>{throw new Error('runtime unavailable')}})).rejects.toThrow(/Não foi possível confirmar.*válida por até 2 minutos.*Aguarde 2 minutos/)
    expect(preparations.verify(binding)).toBeUndefined()
  })

  it('does not dispatch if cancellation arrives during the post-consent snapshot',async()=>{
    const preparations=setup()
    const controller=new AbortController()
    let snapshots=0
    const issue=vi.fn()
    await expect(approvePreparedCliPatch(preparations,binding,{
      signal:controller.signal,isWorkspaceCurrent:()=>true,
      readCurrentHead:async()=>{if(++snapshots===2) controller.abort();return 'b'.repeat(40)},
      confirm:async()=>true,issue,
    })).rejects.toThrow()
    expect(issue).not.toHaveBeenCalled()
    expect(preparations.verify(binding)).toBeDefined()
  })

  it('reserves before the async consent dialog so a concurrent request cannot open a second dialog',async()=>{
    const preparations=setup()
    let enterConsent!:()=>void
    let finishConsent!:(approved:boolean)=>void
    const entered=new Promise<void>(resolve=>{enterConsent=resolve})
    const consent=new Promise<boolean>(resolve=>{finishConsent=resolve})
    const confirm=vi.fn(()=>{enterConsent();return consent})
    const issue=vi.fn(async()=> 'approval-token')
    const dependencies={isWorkspaceCurrent:()=>true,readCurrentHead:async()=> 'b'.repeat(40),confirm,issue}

    const first=approvePreparedCliPatch(preparations,binding,dependencies)
    await entered
    await expect(approvePreparedCliPatch(preparations,binding,dependencies)).rejects.toThrow(/already being approved/)
    expect(confirm).toHaveBeenCalledTimes(1)
    finishConsent(true)
    await expect(first).resolves.toEqual({status:'approved',value:'approval-token'})
    expect(issue).toHaveBeenCalledTimes(1)
    expect(preparations.verify(binding)).toBeUndefined()
  })

  it('releases the reservation when the owner declines so the same preparation can be retried',async()=>{
    const preparations=setup()
    const decline=await approvePreparedCliPatch(preparations,binding,{isWorkspaceCurrent:()=>true,
      readCurrentHead:async()=> 'b'.repeat(40),confirm:async()=>false,issue:async()=> 'unused'})
    expect(decline).toEqual({status:'owner_declined'})
    const retry=await approvePreparedCliPatch(preparations,binding,{isWorkspaceCurrent:()=>true,
      readCurrentHead:async()=> 'b'.repeat(40),confirm:async()=>true,issue:async()=> 'retry-token'})
    expect(retry).toEqual({status:'approved',value:'retry-token'})
  })

  it('releases the reservation when the pre-consent recheck fails so a fresh check can retry',async()=>{
    const preparations=setup()
    const stale=await approvePreparedCliPatch(preparations,binding,{isWorkspaceCurrent:()=>true,
      readCurrentHead:async()=> 'c'.repeat(40),confirm:async()=>true,issue:async()=> 'unused'})
      .catch(error=>String(error))
    expect(stale).toContain('HEAD changed before owner approval')
    const issue=vi.fn(async()=> 'retry-token')
    await expect(approvePreparedCliPatch(preparations,binding,{isWorkspaceCurrent:()=>true,
      readCurrentHead:async()=> 'b'.repeat(40),confirm:async()=>true,issue})).resolves.toEqual({status:'approved',value:'retry-token'})
    expect(issue).toHaveBeenCalledTimes(1)
  })

  it('expires an in-flight reservation during consent and never dispatches it',async()=>{
    let now=1000
    const preparations=new CliPatchPreparations(()=>now)
    preparations.remember({...binding,head:'b'.repeat(40)})
    const issue=vi.fn()
    const result=approvePreparedCliPatch(preparations,binding,{isWorkspaceCurrent:()=>true,readCurrentHead:async()=> 'b'.repeat(40),
      confirm:async()=>{now+=10*60_000;return true},issue})
    await expect(result).rejects.toThrow(/preparation expired during owner approval/)
    expect(issue).not.toHaveBeenCalled()
    expect(preparations.verify(binding)).toBeUndefined()
  })
})
