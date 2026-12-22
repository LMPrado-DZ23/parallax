import {describe, expect, it, vi} from 'vitest'
import type {CliAgents} from './cli-agents'
import {runConsentedCliMissionReview} from './cli-review-consent'

const workspace = {path:'C:\\work\\project', displayName:'Project', projectId:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}
const request = {project_id:workspace.projectId, mission_id:'review-1', goal:'Review the change', prompt:'Only supplied evidence', cli_id:'codex'}
const host = (overrides:Record<string,unknown>={}) => ({hasCliExecutorInjection:()=>true,listTools:()=>[{name:'cli_mission_review_start'}],
  executeTool:vi.fn(async()=>({ok:true,value:{job_id:'job-1'}})),...overrides})
const cliInfo = {id:'codex',name:'Codex CLI',vendor:'OpenAI',billing:'local account',installed:true,usable:true,canLogin:false,version:'1.2.3'}
type TestScanner = Pick<CliAgents, 'scan'>
const cliAgents:TestScanner = {scan:vi.fn(async()=>[cliInfo])}

describe('consented CLI mission review',()=>{
  it('discloses the exact prompt identity and dispatches only after owner consent',async()=>{
    const runtime=host()
    const confirm=vi.fn(async()=>true)
    const result=await runConsentedCliMissionReview({host:runtime as never,cliAgents,workspace,grantId:'workspace-review',request,confirm,
      isWorkspaceCurrent:()=>true})
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({cliName:'Codex CLI',cliId:'codex',version:'1.2.3',projectName:'Project',missionId:'review-1',promptChars:request.prompt.length,promptSha256:expect.stringMatching(/^[a-f0-9]{64}$/)}))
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
