import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { createAgentRuntimeHost } from './agent-runtime-host'
import { CliPatchPreparations } from './cli-patch-preparations'
import { readCliPatchBaseSnapshot } from './cli-patch-workspace'
import { approvePreparedCliPatch } from './cli-patch-sandbox-approval'

const execFileAsync=promisify(execFile)
const roots:string[]=[]
async function measurePhase<T>(name:string, operation:()=>Promise<T>):Promise<T>{
  const started=Date.now()
  try{return await operation()}
  finally{
    const elapsed=Date.now()-started
    if(elapsed>=15_000) console.info(`[docker sandbox integration] ${name}: ${elapsed}ms`)
  }
}
async function tempRoot(){const root=await mkdtemp(path.join(tmpdir(),'parallax-cli-sandbox-integration-'));roots.push(root);return root}
// Windows may retain transient Git/SQLite handles briefly after shutdown.
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100})))})

describe('prepared CLI patch to local sandbox approval integration',()=>{
  it('issues a real runtime approval only for the exact prepared diff and committed HEAD',async()=>{
    const parent=await tempRoot()
    const workspace=path.join(parent,'project')
    const userData=path.join(parent,'userdata')
    await mkdir(workspace)
    await execFileAsync('git',['init','-q'],{cwd:workspace})
    await execFileAsync('git',['config','user.name','Parallax Integration Test'],{cwd:workspace})
    await execFileAsync('git',['config','user.email','parallax-integration@example.invalid'],{cwd:workspace})
    await writeFile(path.join(workspace,'value.txt'),'base\n','utf8')
    await execFileAsync('git',['add','value.txt'],{cwd:workspace})
    await execFileAsync('git',['commit','-qm','integration base'],{cwd:workspace})

    const patch='--- a/value.txt\n+++ b/value.txt\n@@ -1 +1 @@\n-base\n+proposed\n'
    const missionId='cli-patch-12345678'
    const patchSha256=(await import('node:crypto')).createHash('sha256').update(patch,'utf8').digest('hex')
    const snapshot=await readCliPatchBaseSnapshot(workspace,patch)
    const preparations=new CliPatchPreparations()
    preparations.remember({projectId:'project-a',workspacePath:workspace,missionId,patchSha256,head:snapshot.head})
    const command='node -e "process.exit(0)"'
    const host=createAgentRuntimeHost({userData,grants:{
      approver:{scopes:['sandbox:approve'],projectIds:['project-a'],workspaceRoots:[workspace],tools:['patch_validate_approve']},
      executor:{scopes:['sandbox:execute'],projectIds:['project-a'],workspaceRoots:[workspace],tools:['patch_validate']},
    },sandboxEnvironment:{DZ23_SANDBOX_ENABLED:'true',DZ23_SANDBOX_COMMANDS:command,DZ23_SANDBOX_MODE:'process'}})
    try{
      await host.init()
      const result=await approvePreparedCliPatch(preparations,{projectId:'project-a',workspacePath:workspace,missionId,patchSha256,patch},{
        isWorkspaceCurrent:()=>true,
        readCurrentHead:async root=>(await readCliPatchBaseSnapshot(root,patch)).head,
        confirm:async()=>true,
        issue:async expectedBaseHead=>host.executeTool('patch_validate_approve',{workspace,patch,command,timeout_ms:60_000,
          expected_base_head:expectedBaseHead,executor_identity:host.identityForGrant('executor')},'approver'),
      })
      expect(result.status).toBe('approved')
      if(result.status!=='approved') return
      expect(result.value.ok).toBe(true)
      expect(result.value.value).toMatchObject({approver_identity:host.identityForGrant('approver'),executor_identity:host.identityForGrant('executor')})
      expect(preparations.verify({projectId:'project-a',workspacePath:workspace,missionId,patchSha256,patch})).toBeUndefined()
    }finally{await host.shutdown()}
  // The test starts a real runtime and performs multiple Git snapshots.
  // Allow its finally block to finish before Vitest starts directory cleanup.
  },240_000)

  it('executes an owner-approved patch in the real Docker sandbox while preserving the original workspace',async({skip})=>{
    try{
      await measurePhase('docker info',()=>execFileAsync('docker',['info','--format','{{.ServerVersion}}'],{timeout:180_000}))
      await measurePhase('image inspect',()=>execFileAsync('docker',['image','inspect','dz23/sandbox-node22:local','--format','{{.Id}}'],{timeout:180_000}))
    }catch(error){
      const failure=error as NodeJS.ErrnoException & {killed?:boolean;stderr?:string}
      if(!failure.killed && (failure.code==='ENOENT' || /cannot connect to the docker daemon|no such image/i.test(failure.stderr??''))){
        skip('Docker daemon or dz23/sandbox-node22:local image is unavailable');return
      }
      throw error
    }

    const parent=await tempRoot()
    const workspace=path.join(parent,'project')
    await mkdir(workspace)
    await execFileAsync('git',['init','-q'],{cwd:workspace})
    await execFileAsync('git',['config','user.name','Parallax Docker Integration Test'],{cwd:workspace})
    await execFileAsync('git',['config','user.email','parallax-docker@example.invalid'],{cwd:workspace})
    await writeFile(path.join(workspace,'value.txt'),'base\n','utf8')
    await execFileAsync('git',['add','value.txt'],{cwd:workspace})
    await execFileAsync('git',['commit','-qm','docker integration base'],{cwd:workspace})

    const patch='--- a/value.txt\n+++ b/value.txt\n@@ -1 +1 @@\n-base\n+proposed\n'
    const missionId='cli-patch-docker-12345678'
    const patchSha256=(await import('node:crypto')).createHash('sha256').update(patch,'utf8').digest('hex')
    const snapshot=await readCliPatchBaseSnapshot(workspace,patch)
    const preparations=new CliPatchPreparations()
    preparations.remember({projectId:'project-docker',workspacePath:workspace,missionId,patchSha256,head:snapshot.head})
    const command=`node -e "const f=require('node:fs');process.exit(f.readFileSync('value.txt','utf8').trim()==='proposed'?0:1)"`
    const host=createAgentRuntimeHost({userData:path.join(parent,'userdata'),grants:{
      approver:{scopes:['sandbox:approve'],projectIds:['project-docker'],workspaceRoots:[workspace],tools:['patch_validate_approve']},
      executor:{scopes:['sandbox:execute'],projectIds:['project-docker'],workspaceRoots:[workspace],tools:['patch_validate']},
    },sandboxEnvironment:{DZ23_SANDBOX_ENABLED:'true',DZ23_SANDBOX_COMMANDS:command,DZ23_SANDBOX_MODE:'docker',
      DZ23_SANDBOX_IMAGE:'dz23/sandbox-node22:local',DZ23_SANDBOX_TIMEOUT_MS:'60000'}})
    try{
      await measurePhase('runtime init',()=>host.init())
      const approved=await measurePhase('owner approval',()=>approvePreparedCliPatch(preparations,{projectId:'project-docker',workspacePath:workspace,missionId,patchSha256,patch},{
        isWorkspaceCurrent:()=>true,
        readCurrentHead:async root=>(await readCliPatchBaseSnapshot(root,patch)).head,
        confirm:async()=>true,
        issue:async expectedBaseHead=>host.executeTool('patch_validate_approve',{workspace,patch,command,timeout_ms:60_000,
          expected_base_head:expectedBaseHead,executor_identity:host.identityForGrant('executor')},'approver'),
      }))
      expect(approved.status).toBe('approved')
      if(approved.status!=='approved'||!approved.value.ok)return
      const approval=approved.value.value as {approval_token?:unknown}
      expect(typeof approval.approval_token).toBe('string')
      if(typeof approval.approval_token!=='string')return
      const validation=await measurePhase('sandbox validation',()=>host.executeTool('patch_validate',{workspace,patch,command,timeout_ms:60_000,approval_token:approval.approval_token},'executor'))
      // Only report known static messages. Docker stderr, paths and credentials
      // must never be printed by an integration test.
      const knownSetupMessages = new Set([
        'could not verify that the Docker engine is local',
        'patch validation requires a Docker endpoint classified as local',
        'Docker repository staging timed out',
        'Docker producer could not read the repository Git objects',
        'Docker producer could not prepare the repository pack',
        'Docker could not start patch validation',
        'Docker could not prepare the bounded repository staging',
        'Docker sandbox container cleanup did not complete reliably',
      ])
      const error = !validation.ok ? validation.error as {code?:string; message?:string} : undefined
      const diagnostic = error?.message && knownSetupMessages.has(error.message) ? error.message : 'unclassified setup error'
      expect(validation.ok, `${error?.code ?? 'unknown'}: ${diagnostic}`).toBe(true)
      if(!validation.ok)return
      expect(validation.value).toMatchObject({applied:true,passed:true,exit_code:0,files_changed:['value.txt'],head:snapshot.head,network:'none'})
      expect(await (await import('node:fs/promises')).readFile(path.join(workspace,'value.txt'),'utf8')).toBe('base\n')
      expect((await execFileAsync('git',['status','--porcelain'],{cwd:workspace})).stdout).toBe('')
    }finally{await measurePhase('runtime shutdown',()=>host.shutdown())}
  },600_000)
})
