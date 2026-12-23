import {describe, expect, it, vi} from 'vitest'
import type {CliAgents} from './cli-agents'
import {runConsentedCliMissionReview} from './cli-review-consent'

const workspace = {path:'C:\\work\\project', displayName:'Project', projectId:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}
const request = {project_id:workspace.projectId, mission_id:'review-1', goal:'Review the change', prompt:'Only supplied evidence', cli_id:'codex'}
const host = (overrides:Record<string,unknown>={}) => ({hasCliExecutorInjection:()=>true,listTools:()=>[{name:'cli_mission_review_start'},{name:'workspace_read'}],
  executeTool:vi.fn(async(name:string)=>name==='workspace_read'?({ok:true,value:{path:'src/file.ts',content:'export const safe = true'}}):({ok:true,value:{job_id:'job-1'}})),...overrides})
const cliInfo = {id:'codex',name:'Codex CLI',vendor:'OpenAI',billing:'local account',installed:true,usable:true,canLogin:false,version:'1.2.3'}
type TestScanner = Pick<CliAgents, 'scan'>
const cliAgents:TestScanner = {scan:vi.fn(async()=>[cliInfo])}

describe('consented CLI mission review',()=>{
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
