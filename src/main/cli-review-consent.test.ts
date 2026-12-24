import {describe, expect, it, vi} from 'vitest'
import {fileURLToPath} from 'node:url'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {CliAgents} from './cli-agents'
import {runConsentedCliMissionReview,runConsentedCliPatchAudit} from './cli-review-consent'

const workspace = {path:'C:\\work\\project', displayName:'Project', projectId:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}
const request = {project_id:workspace.projectId, mission_id:'review-1', goal:'Review the change', prompt:'Only supplied evidence', cli_id:'codex'}
const host = (overrides:Record<string,unknown>={}) => ({hasCliExecutorInjection:()=>true,listTools:()=>[{name:'cli_mission_review_start'},{name:'workspace_read'}],
  executeTool:vi.fn(async(name:string)=>name==='workspace_read'?({ok:true,value:{path:'src/file.ts',content:'export const safe = true'}}):({ok:true,value:{job_id:'job-1'}})),...overrides})
const cliInfo = {id:'codex',name:'Codex CLI',vendor:'OpenAI',billing:'local account',installed:true,usable:true,canLogin:false,version:'1.2.3'}
type TestScanner = Pick<CliAgents, 'scan'>
const cliAgents:TestScanner = {scan:vi.fn(async()=>[cliInfo])}

describe('consented CLI mission review',()=>{
  it('rejects executable replacement during audit consent',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-audit-executable-'))
    try {
      const author=join(root,'author'), reviewer=join(root,'reviewer')
      await writeFile(author,'author'); await writeFile(reviewer,'reviewer')
      const content='--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n'
      const digest=await import('node:crypto').then(({createHash})=>createHash('sha256').update(content).digest('hex'))
      const runtime=host({executeTool:vi.fn(async()=>({ok:true,value:{project_id:workspace.projectId,mission_id:'patch-1',task_id:'cli-patch',content,author_cli_id:'codex',sha256:digest,chars:content.length}}))})
      await expect(runConsentedCliPatchAudit({host:runtime as never,cliAgents:{scan:async()=>[
        {...cliInfo,path:author},{...cliInfo,id:'claude',path:reviewer}]} as never,workspace,grantId:'runtime',
        request:{project_id:workspace.projectId,mission_id:'audit-1',source_mission_id:'patch-1',source_sha256:digest,goal:'Audit',cli_id:'claude'},
        confirm:async()=>{await writeFile(reviewer,'replaced reviewer');return true},isWorkspaceCurrent:()=>true}))
        .rejects.toThrow('mudaram durante a confirmação')
      expect(runtime.executeTool).toHaveBeenCalledTimes(1)
    } finally {await rm(root,{recursive:true,force:true})}
  })

  it('rejects different CLI IDs resolving to the same executable',async()=>{
    const content='diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n'
    const digest=await import('node:crypto').then(({createHash})=>createHash('sha256').update(content).digest('hex'))
    const runtime=host({executeTool:vi.fn(async()=>({ok:true,value:{project_id:workspace.projectId,mission_id:'patch-1',task_id:'cli-patch',content,author_cli_id:'codex',sha256:digest,chars:content.length}}))})
    const confirm=vi.fn(async()=>true)
    await expect(runConsentedCliPatchAudit({host:runtime as never,cliAgents:{scan:async()=>[
      {...cliInfo,path:process.execPath},{...cliInfo,id:'alias',path:process.execPath}]} as never,
      workspace,grantId:'runtime',request:{project_id:workspace.projectId,mission_id:'audit-1',source_mission_id:'patch-1',source_sha256:digest,goal:'Audit',cli_id:'alias'},confirm,isWorkspaceCurrent:()=>true}))
      .rejects.toThrow('outro alias')
    expect(confirm).not.toHaveBeenCalled()
  })

  it('binds patch audit to the persisted digest and rejects the author CLI before consent',async()=>{
    const content='diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n'
    const digest=await import('node:crypto').then(({createHash})=>createHash('sha256').update(content).digest('hex'))
    const source={project_id:workspace.projectId,mission_id:'patch-1',task_id:'cli-patch',content,author_cli_id:'codex',sha256:digest,chars:content.length}
    const runtime=host({executeTool:vi.fn(async(name:string)=>name==='cli_mission_patch_read'?({ok:true,value:source}):({ok:true,value:{job_id:'audit-job'}}))})
    const confirm=vi.fn(async()=>true)
    const result=await runConsentedCliPatchAudit({host:runtime as never,cliAgents:{scan:vi.fn(async()=>[{...cliInfo,path:process.execPath},{...cliInfo,id:'claude',name:'Claude Code',path:fileURLToPath(import.meta.url)}])} as never,
      workspace,grantId:'runtime',request:{project_id:workspace.projectId,mission_id:'audit-1',source_mission_id:'patch-1',source_sha256:digest,goal:'Audit',cli_id:'claude'},confirm,isWorkspaceCurrent:()=>true})
    expect(result).toMatchObject({ok:true,value:{job_id:'audit-job'}})
    expect(runtime.executeTool).toHaveBeenNthCalledWith(1,'cli_mission_patch_read',{project_id:workspace.projectId,mission_id:'patch-1',task_id:'cli-patch'},'runtime')
    expect(runtime.executeTool).toHaveBeenNthCalledWith(2,'cli_mission_review_start',expect.objectContaining({mission_id:'audit-1',cli_id:'claude',prompt:expect.stringContaining(content),acceptance_criteria:expect.arrayContaining([expect.stringContaining(digest),expect.stringContaining('autora do diff: codex')])}),'runtime')
    const sameAuthor=host({executeTool:vi.fn(async()=>({ok:true,value:source}))})
    const denied=vi.fn(async()=>true)
    await expect(runConsentedCliPatchAudit({host:sameAuthor as never,cliAgents,workspace,grantId:'runtime',
      request:{project_id:workspace.projectId,mission_id:'audit-2',source_mission_id:'patch-1',source_sha256:digest,goal:'Audit',cli_id:'codex'},confirm:denied,isWorkspaceCurrent:()=>true})).rejects.toThrow('CLI autora')
    expect(denied).not.toHaveBeenCalled()
    expect(sameAuthor.executeTool).toHaveBeenCalledTimes(1)
  })

  it('rejects a patch artifact whose content does not match its declared digest',async()=>{
    const runtime=host({executeTool:vi.fn(async()=>({ok:true,value:{project_id:workspace.projectId,mission_id:'patch-1',task_id:'cli-patch',content:'diff --git a/a b/a',author_cli_id:'codex',sha256:'0'.repeat(64)}}))})
    await expect(runConsentedCliPatchAudit({host:runtime as never,cliAgents:{scan:vi.fn(async()=>[{...cliInfo,id:'claude'}])} as never,
      workspace,grantId:'runtime',request:{project_id:workspace.projectId,mission_id:'audit-1',source_mission_id:'patch-1',source_sha256:'0'.repeat(64),goal:'Audit',cli_id:'claude'},confirm:async()=>true,isWorkspaceCurrent:()=>true}))
      .rejects.toThrow('vincular o diff completo')
    expect(runtime.executeTool).toHaveBeenCalledTimes(1)
  })

  it('rejects a persisted patch changed after the renderer loaded it',async()=>{
    const content='diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n'
    const digest=await import('node:crypto').then(({createHash})=>createHash('sha256').update(content).digest('hex'))
    const runtime=host({executeTool:vi.fn(async()=>({ok:true,value:{project_id:workspace.projectId,mission_id:'patch-1',task_id:'cli-patch',content,author_cli_id:'codex',sha256:digest,chars:content.length}}))})
    await expect(runConsentedCliPatchAudit({host:runtime as never,cliAgents:{scan:vi.fn(async()=>[{...cliInfo,id:'claude'}])} as never,
      workspace,grantId:'runtime',request:{project_id:workspace.projectId,mission_id:'audit-1',source_mission_id:'patch-1',source_sha256:'f'.repeat(64),goal:'Audit',cli_id:'claude'},confirm:async()=>true,isWorkspaceCurrent:()=>true}))
      .rejects.toThrow('mudou desde que foi carregado')
    expect(runtime.executeTool).toHaveBeenCalledTimes(1)
  })
  it('discloses the exact prompt identity and dispatches only after owner consent',async()=>{
    const runtime=host()
    const confirm=vi.fn(async()=>true)
    const result=await runConsentedCliMissionReview({host:runtime as never,cliAgents,workspace,grantId:'workspace-review',request,confirm,
      isWorkspaceCurrent:()=>true})
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({cliName:'Codex CLI',cliId:'codex',version:'1.2.3',projectName:'Project',missionId:'review-1',promptChars:request.prompt.length,promptSha256:expect.stringMatching(/^[a-f0-9]{64}$/),evidenceFiles:[]}))
    expect(runtime.executeTool).toHaveBeenCalledWith('cli_mission_review_start',request,'workspace-review')
    expect(result).toEqual({ok:true,value:{job_id:'job-1'}})
  })

  it('does not dispatch when the owner declines or the workspace changes during consent',async()=>{
    const declinedHost=host()
    await expect(runConsentedCliMissionReview({host:declinedHost as never,cliAgents,workspace,grantId:'workspace-review',request,confirm:async()=>false,isWorkspaceCurrent:()=>true}))
      .resolves.toMatchObject({ok:true,value:{status:'owner_declined'}})
    expect(declinedHost.executeTool).not.toHaveBeenCalled()
    const changedHost=host()
    await expect(runConsentedCliMissionReview({host:changedHost as never,cliAgents,workspace,grantId:'workspace-review',request,confirm:async()=>true,isWorkspaceCurrent:()=>false}))
      .rejects.toThrow('mudou durante a confirmação')
    expect(changedHost.executeTool).not.toHaveBeenCalled()
  })

  it('rechecks the CLI binary version after consent before creating the mission',async()=>{
    const runtime=host()
    const scanner:TestScanner={scan:vi.fn().mockResolvedValueOnce([cliInfo]).mockResolvedValueOnce([{...cliInfo,version:'9.9.9'}])}
    await expect(runConsentedCliMissionReview({host:runtime as never,cliAgents:scanner,workspace,grantId:'workspace-review',request,confirm:async()=>true,isWorkspaceCurrent:()=>true}))
      .rejects.toThrow('CLI mudou')
    expect(runtime.executeTool).not.toHaveBeenCalled()
  })

  it('sends only explicitly selected bounded evidence after disclosing its identity and rechecking it',async()=>{
    const runtime=host()
    const input={...request,evidence_paths:['src/file.ts']}
    let disclosed: any
    const confirm=vi.fn(async(value:any)=>{disclosed=value;return true})
    await runConsentedCliMissionReview({host:runtime as never,cliAgents,workspace,grantId:'workspace-review',request:input,confirm,isWorkspaceCurrent:()=>true})
    expect(runtime.executeTool).toHaveBeenNthCalledWith(1,'workspace_read',{workspace:workspace.path,path:'src/file.ts'},'workspace-review')
    expect(runtime.executeTool).toHaveBeenNthCalledWith(2,'workspace_read',{workspace:workspace.path,path:'src/file.ts'},'workspace-review')
    expect(disclosed?.evidenceFiles).toEqual([expect.objectContaining({path:'src/file.ts',chars:24,sha256:expect.stringMatching(/^[a-f0-9]{64}$/)})])
    expect(runtime.executeTool).toHaveBeenNthCalledWith(3,'cli_mission_review_start',expect.objectContaining({
      ...request,prompt:expect.stringContaining('export const safe = true'),
    }),'workspace-review')
    expect((runtime.executeTool as ReturnType<typeof vi.fn>).mock.calls[2][1]).not.toHaveProperty('evidence_paths')
  })

  it('fails closed when selected evidence changes after consent or is oversized',async()=>{
    let reads=0
    const changed=host({executeTool:vi.fn(async(name:string)=>name==='workspace_read'
      ?({ok:true,value:{path:'src/file.ts',content:reads++===0?'before':'after'}}):({ok:true,value:{job_id:'job-1'}}))})
    await expect(runConsentedCliMissionReview({host:changed as never,cliAgents,workspace,grantId:'workspace-review',request:{...request,evidence_paths:['src/file.ts']},confirm:async()=>true,isWorkspaceCurrent:()=>true}))
      .rejects.toThrow('mudou durante a confirmação')
    expect(changed.executeTool).not.toHaveBeenCalledWith('cli_mission_review_start',expect.anything(),'workspace-review')
    const oversized=host({executeTool:vi.fn(async()=>({ok:true,value:{path:'large.txt',content:'x'.repeat(8001)}}))})
    await expect(runConsentedCliMissionReview({host:oversized as never,cliAgents,workspace,grantId:'workspace-review',request:{...request,evidence_paths:['large.txt']},confirm:async()=>true,isWorkspaceCurrent:()=>true}))
      .rejects.toThrow('excedem o limite')
    expect(oversized.executeTool).not.toHaveBeenCalledWith('cli_mission_review_start',expect.anything(),'workspace-review')
  })

  it('rejects absolute, traversal and duplicate evidence paths before workspace reads',async()=>{
    for(const evidence_paths of [['../outside'],['C:\\outside'],['src/a.ts','src/a.ts'],['src/file\n--- injected marker']]) {
      const runtime=host()
      await expect(runConsentedCliMissionReview({host:runtime as never,cliAgents,workspace,grantId:'workspace-review',request:{...request,evidence_paths},confirm:async()=>true,isWorkspaceCurrent:()=>true}))
        .rejects.toThrow('relativos, únicos')
      expect(runtime.executeTool).not.toHaveBeenCalled()
    }
  })

  it('fails closed for a missing executor, wrong project, unsafe CLI ID or unusable CLI',async()=>{
    const invalidCases:Array<{runtime?:ReturnType<typeof host>; scanner?:TestScanner; input?:typeof request}> = [
      {runtime:host({hasCliExecutorInjection:()=>false})},
      {input:{...request,project_id:'parallax-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'}},
      {input:{...request,cli_id:'../codex'}},
      {scanner:{scan:async()=>[{...cliInfo,usable:false}]}},
    ]
    for (const invalid of invalidCases) {
      const runtime=invalid.runtime??host()
      await expect(runConsentedCliMissionReview({host:runtime as never,cliAgents:(invalid.scanner??cliAgents) as never,workspace,grantId:'workspace-review',request:invalid.input??request,confirm:async()=>true,isWorkspaceCurrent:()=>true}))
        .rejects.toThrow()
      expect(runtime.executeTool).not.toHaveBeenCalled()
    }
  })
})
