import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {resolve} from 'node:path'
import {spawn, type ChildProcess} from 'node:child_process'
import {describe,it,expect} from 'vitest'
import {createAcpProfileVerifierProcess} from './dz23-acp-profile-verifier-process'

function childFor(status: unknown, code: number | null = 0, signal: NodeJS.Signals | null = null) {
  const child = new EventEmitter() as ChildProcess
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  Object.assign(child, {stdin,stdout,stderr:null,kill:()=>true})
  stdin.on('finish', () => setImmediate(() => {
    stdout.end(`${JSON.stringify(status)}\n`)
    child.emit('close',code,signal)
  }))
  return child
}

describe('createAcpProfileVerifierProcess',()=>{
  const node={executable:process.execPath,version:process.version,runAsElectron:false}
  const scriptPath=resolve(process.cwd(),'integrations/agents-runtime/src/profile-verifier-cli.js')

  it('spawns only the configured verifier with minimal environment and accepts a verified receipt',async()=>{
    let args:string[]=[];let spawnOptions:any;let stdinText=''
    const spawnProcess=((...call:unknown[])=>{
      args=call[1] as string[];spawnOptions=call[2];const child=childFor({verified:true,cleanupConfirmed:true});
      child.stdin?.on('data',chunk=>{stdinText+=chunk.toString()});return child
    }) as unknown as typeof spawn
    const verify=createAcpProfileVerifierProcess({scriptPath,resolveNode:async()=>node,spawnProcess,env:{SYSTEMROOT:'C:\\Windows',OPENAI_API_KEY:'must-not-cross'}})
    const result=await verify({id:'opaque-profile'})
    expect(result).toEqual({verified:true,cleanupConfirmed:true})
    expect(args).toEqual([scriptPath])
    expect(spawnOptions.shell).toBe(false)
    expect(spawnOptions.env).toEqual({SYSTEMROOT:'C:\\Windows'})
    expect(stdinText).toBe('{"id":"opaque-profile"}')
  })

  it('fails closed on malformed receipts and never returns child diagnostics',async()=>{
    const spawnProcess=(()=>childFor({verified:false,cleanupConfirmed:false,detail:'SECRET'},1)) as unknown as typeof spawn
    const verify=createAcpProfileVerifierProcess({scriptPath,resolveNode:async()=>node,spawnProcess})
    await expect(verify({})).resolves.toEqual({verified:false,cleanupConfirmed:false})
  })

  it('bounds profile JSON before starting a child',async()=>{
    let spawned=false
    const spawnProcess=(()=>{spawned=true;return childFor({verified:false,cleanupConfirmed:true},1)}) as unknown as typeof spawn
    const verify=createAcpProfileVerifierProcess({scriptPath,resolveNode:async()=>node,spawnProcess})
    await expect(verify({blob:'x'.repeat(256*1024)})).resolves.toEqual({verified:false,cleanupConfirmed:true})
    expect(spawned).toBe(false)
  })

  it('runs the packaged verifier and rejects an invalid profile without Docker',async()=>{
    const verify=createAcpProfileVerifierProcess({scriptPath,resolveNode:async()=>node})
    await expect(verify({secret:'NO_ECHO'})).resolves.toEqual({verified:false,cleanupConfirmed:true})
  })
})
