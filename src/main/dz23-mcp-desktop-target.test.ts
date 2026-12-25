import {afterEach,describe,expect,it} from 'vitest'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDz23McpDesktopTarget} from './dz23-mcp-desktop-target'
import {createDesktopReceiptStore} from './dz23-mcp-desktop-target-receipts'

const requestId='8ac2a930-9b4a-4e74-994b-300f376982eb'
const directories:string[]=[]
function journalDirectory(){const dir=mkdtempSync(join(tmpdir(),'parallax-desktop-receipts-'));directories.push(dir);return dir}
afterEach(()=>{for(const dir of directories.splice(0)) rmSync(dir,{recursive:true,force:true})})

function controller(overrides:Partial<Parameters<typeof createDz23McpDesktopTarget>[0]>={}) {
  const calls:string[]=[]
  let state={installed:true,connected:false}
  const value=createDz23McpDesktopTarget({
    receiptStore:createDesktopReceiptStore(journalDirectory()),
    getState:async()=>({...state}),
    connect:async()=>{calls.push('connect');state={...state,connected:true};return {ok:true,port:4321}},
    disconnect:async()=>{calls.push('disconnect');state={...state,connected:false};return {ok:true}},
    confirm:async(action,target)=>{calls.push(`confirm:${action}:${target}`);return true},
    ...overrides,
  })
  return {value,calls,setState:(next:typeof state)=>{state=next}}
}

describe('MCP desktop destination action consent controller',()=>{
  it('rejects oversized journal records before any dispatch',async()=>{
    const directory=journalDirectory()
    writeFileSync(join(directory,`${requestId}.json`),' '.repeat(1025))
    let writes=0
    const value=createDz23McpDesktopTarget({receiptStore:createDesktopReceiptStore(directory),
      getState:async()=>({installed:true,connected:false}),confirm:async()=>true,
      connect:async()=>{writes++;return {ok:true}},disconnect:async()=>({ok:true})})
    await expect(value.execute({request_id:requestId,target_id:'codex',action:'connect'})).rejects.toThrow('size limit')
    expect(writes).toBe(0)
  })

  it('publishes without truncating a preexisting predictable temporary file',()=>{
    const directory=journalDirectory()
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    const legacy=join(directory,`${requestId}.json.tmp`)
    writeFileSync(legacy,'preserve')
    const store=createDesktopReceiptStore(directory)
    store.begin(input)
    store.finish(input,'connected')
    store.release(input)
    expect(readFileSync(legacy,'utf8')).toBe('preserve')
    expect(store.list()[0].state).toBe('connected')
  })

  it('recovers a lock left by a dead process before publishing intent',()=>{
    const directory=journalDirectory()
    const child=spawnSync(process.execPath,['-e','process.stdout.write(String(process.pid))'],{encoding:'utf8'})
    expect(child.status).toBe(0)
    const pid=Number(child.stdout)
    const lock=join(directory,'codex.lock')
    writeFileSync(lock,JSON.stringify({id:requestId,pid}))
    const store=createDesktopReceiptStore(directory)
    expect(store.list()).toEqual([])
    expect(existsSync(lock)).toBe(false)
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    store.begin(input)
    expect(store.list()[0].state).toBe('pending')
    store.release(input)
  })
  it('does not reconcile an in-progress write from a second controller',async()=>{
    const directory=journalDirectory()
    let connected=false,writes=0,entered!:()=>void,release!:()=>void
    const started=new Promise<void>(resolve=>{entered=resolve})
    const waiting=new Promise<void>(resolve=>{release=resolve})
    const options={receiptStore:createDesktopReceiptStore(directory),getState:async()=>({installed:true,connected}),
      confirm:async()=>true,disconnect:async()=>({ok:true}),connect:async()=>{writes++;connected=true;entered();await waiting;return {ok:true}}}
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    const first=createDz23McpDesktopTarget(options).execute(input)
    await started
    try {
      await expect(createDz23McpDesktopTarget(options).execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    } finally {release()}
    await expect(first).resolves.toMatchObject({status:'connected'})
    expect(writes).toBe(1)
  })
  it('fails closed on a corrupt journal before confirmation or dispatch',async()=>{
    const directory=journalDirectory()
    writeFileSync(join(directory,`${requestId}.json`),'{broken')
    let writes=0,confirmations=0
    const value=createDz23McpDesktopTarget({receiptStore:createDesktopReceiptStore(directory),
      getState:async()=>({installed:true,connected:false}),confirm:async()=>{confirmations++;return true},
      connect:async()=>{writes++;return {ok:true}},disconnect:async()=>({ok:true})})
    await expect(value.execute({request_id:requestId,target_id:'codex',action:'connect'})).rejects.toThrow()
    expect([writes,confirmations]).toEqual([0,0])
  })

  it('keeps a pending receipt when reconciliation cannot read the destination',async()=>{
    const directory=journalDirectory()
    const store=createDesktopReceiptStore(directory)
    const input={request_id:requestId,target_id:'codex' as const,action:'disconnect' as const}
    store.begin(input)
    store.release(input)
    let writes=0
    const value=createDz23McpDesktopTarget({receiptStore:store,getState:async()=>{throw new Error('unavailable')},
      confirm:async()=>true,connect:async()=>({ok:true}),disconnect:async()=>{writes++;return {ok:true}}})
    await expect(value.execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    expect(store.list()[0].state).toBe('pending')
    expect(writes).toBe(0)
  })
  it('retains uncertain writes across restart and blocks new requests for that destination',async()=>{
    const directory=journalDirectory()
    let writes=0
    const options={receiptStore:createDesktopReceiptStore(directory),getState:async()=>({installed:true,connected:false}),
      connect:async()=>{writes++;throw new Error('acknowledgement lost')},disconnect:async()=>({ok:true}),confirm:async()=>true}
    const value=createDz23McpDesktopTarget(options)
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    await expect(value.execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    const restarted=createDz23McpDesktopTarget({...options,receiptStore:createDesktopReceiptStore(directory)})
    await expect(restarted.execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    await expect(restarted.execute({...input,request_id:'00000000-0000-4000-8000-000000000fff'})).resolves.toMatchObject({status:'busy'})
    expect(writes).toBe(1)
  })

  it('reconciles a proven postcondition after restart without repeating the write',async()=>{
    const directory=journalDirectory()
    let connected=false,writes=0
    const options={receiptStore:createDesktopReceiptStore(directory),getState:async()=>({installed:true,connected}),
      connect:async()=>{writes++;connected=true;throw new Error('lost acknowledgement')},disconnect:async()=>({ok:true}),confirm:async()=>true}
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    await expect(createDz23McpDesktopTarget(options).execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    const restarted=createDz23McpDesktopTarget({...options,receiptStore:createDesktopReceiptStore(directory)})
    await expect(restarted.execute(input)).resolves.toMatchObject({status:'connected'})
    await expect(createDz23McpDesktopTarget(options).execute(input)).resolves.toMatchObject({status:'connected'})
    expect(writes).toBe(1)
  })
  it('binds confirmation to a snapshot even when the caller mutates the request',async()=>{
    let release!:(approved:boolean)=>void
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const approval=new Promise<boolean>(resolve=>{release=resolve})
    const {value,calls}=controller({confirm:async(_action,target)=>{expect(target).toBe('codex');entered();return approval}})
    const input={request_id:requestId,target_id:'codex' as 'codex'|'claude_code',action:'connect' as const}
    const pending=value.execute(input)
    await reached
    input.target_id='claude_code'
    release(true)
    await expect(pending).resolves.toMatchObject({target_id:'codex',status:'connected'})
    expect(calls).toEqual(['connect'])
    await expect(value.execute(input)).rejects.toThrow('already bound')
  })
  it('keeps a lost write acknowledgement unconfirmed and does not repeat it on retry',async()=>{
    const connect=async()=>{throw new Error('acknowledgement lost')}
    const write=controller({connect})
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    await expect(write.value.execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    await expect(write.value.execute(input)).resolves.toMatchObject({status:'unconfirmed'})
    expect(write.calls.filter(call=>call.startsWith('confirm:'))).toHaveLength(1)
  })

  it('releases the in-flight request after an initial state read fails',async()=>{
    let reads=0
    const {value}=controller({getState:async()=>{if (++reads===1) throw new Error('read failed');return {installed:true,connected:true}}})
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    await expect(value.execute(input)).rejects.toThrow('read failed')
    await expect(value.execute(input)).resolves.toMatchObject({status:'already_connected'})
  })
  it('does not report a connection when the resulting profile state does not change',async()=>{
    const {value}=controller({connect:async()=>({ok:true})})
    await expect(value.execute({request_id:requestId,target_id:'codex',action:'connect'})).resolves.toMatchObject({status:'unconfirmed'})
  })

  it('does not report a disconnection when the profile remains connected',async()=>{
    const {value}=controller({getState:async()=>({installed:true,connected:true}),disconnect:async()=>({ok:true})})
    await expect(value.execute({request_id:requestId,target_id:'codex',action:'disconnect'})).resolves.toMatchObject({status:'unconfirmed'})
  })

  it('reports uncertainty when the post-write state cannot be read',async()=>{
    let reads=0
    const {value}=controller({getState:async()=>{
      if (++reads>2) throw new Error('inventory unavailable')
      return {installed:true,connected:false}
    }})
    await expect(value.execute({request_id:requestId,target_id:'codex',action:'connect'})).resolves.toMatchObject({status:'unconfirmed'})
  })

  it('requires owner confirmation and returns only bounded status fields',async()=>{
    const {value,calls}=controller()
    const input={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    await expect(value.execute(input)).resolves.toEqual({status:'connected',...input})
    expect(calls).toEqual(['confirm:connect:codex','connect'])
  })

  it('does not connect when native confirmation is declined',async()=>{
    const {value,calls}=controller({confirm:async()=>false})
    await expect(value.execute({request_id:requestId,target_id:'codex',action:'connect'})).resolves.toMatchObject({status:'cancelled'})
    expect(calls).toEqual([])
  })

  it('requires owner confirmation before restoring a connected destination',async()=>{
    const {value,calls,setState}=controller()
    setState({installed:true,connected:true})
    const input={request_id:requestId,target_id:'claude_desktop' as const,action:'disconnect' as const}
    await expect(value.execute(input)).resolves.toEqual({status:'disconnected',...input})
    expect(calls).toEqual(['confirm:disconnect:claude_desktop','disconnect'])
  })

  it('checks installation and rechecks state after confirmation before changing a profile',async()=>{
    const notInstalled=controller({getState:async()=>({installed:false,connected:false})})
    await expect(notInstalled.value.execute({request_id:requestId,target_id:'codex',action:'connect'})).resolves.toMatchObject({status:'not_installed'})
    expect(notInstalled.calls).toEqual([])
    let reads=0
    const changedDuringPrompt=controller({getState:async()=>({installed:true,connected:++reads>1})})
    await expect(changedDuringPrompt.value.execute({request_id:requestId,target_id:'codex',action:'connect'})).resolves.toMatchObject({status:'already_connected'})
    expect(changedDuringPrompt.calls).toEqual(['confirm:connect:codex'])
  })

  it('does not change a destination when the request is cancelled while owner confirmation is open',async()=>{
    let release!:(approved:boolean)=>void
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const confirmation=new Promise<boolean>(resolve=>{release=resolve})
    const {value,calls}=controller({confirm:async()=>{entered();return confirmation}})
    const abort=new AbortController()
    const pending=value.execute({request_id:requestId,target_id:'codex',action:'connect'},{signal:abort.signal})
    await reached
    abort.abort()
    release(true)
    await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(calls).not.toContain('connect')
  })

  it('serializes actions by destination and makes request retries idempotent',async()=>{
    let release!:(approved:boolean)=>void
    let entered!:()=>void
    const reached=new Promise<void>(resolve=>{entered=resolve})
    const approval=new Promise<boolean>(resolve=>{release=resolve})
    const {value,calls}=controller({confirm:async()=>{entered();return approval}})
    const firstInput={request_id:requestId,target_id:'codex' as const,action:'connect' as const}
    const first=value.execute(firstInput)
    await reached
    const retry=value.execute(firstInput)
    const competing=await value.execute({request_id:'8ac2a930-9b4a-4e74-994b-300f376982ec',target_id:'codex',action:'disconnect'})
    expect(competing.status).toBe('busy')
    release(true)
    const [one,two]=await Promise.all([first,retry])
    expect(one).toEqual(two)
    expect(calls.filter(call=>call==='connect')).toHaveLength(1)
  })

  it('rejects request-id rebinding and invalid targets',async()=>{
    const {value}=controller()
    await value.execute({request_id:requestId,target_id:'codex',action:'connect'})
    await expect(value.execute({request_id:requestId,target_id:'claude_code',action:'connect'})).rejects.toThrow('already bound')
    await expect(value.execute({request_id:'invalid',target_id:'codex',action:'connect'})).rejects.toThrow('invalid desktop target action')
  })
})
