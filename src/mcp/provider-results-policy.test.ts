import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createParallaxRuntimeBridge } from './runtime-bridge'
import { createParallaxServer } from './server'

it('requests local policy changes through MCP and preserves cancellation', async () => {
  const root=await mkdtemp(join(tmpdir(),'parallax-results-policy-'))
  const requestId='123e4567-e89b-42d3-a456-426614174000'
  const calls: {method:string;body:unknown}[]=[]
  const fetchLocal=vi.fn(async (_url:RequestInfo|URL,init?:RequestInit)=>{
    calls.push({method:init?.method ?? '',body:init?.body?JSON.parse(String(init.body)):undefined})
    const body=init?.body?JSON.parse(String(init.body)) as {request_id:string;enabled:boolean}:undefined
    return Response.json(body?{request_id:body.request_id,status:body.enabled?'cancelled':'updated',...(!body.enabled?{enabled:false}:{})}
      :{policy:{enabled:false,retention_days:7,max_bytes:5242880,max_item_bytes:262144,encrypt:true}})
  }) as typeof fetch
  await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:12345',token:'a'.repeat(64)}))
  const runtime=createParallaxRuntimeBridge(root,fetchLocal)
  const mcp=createParallaxServer({env:{},dataDir:root,runtimeBridge:runtime})
  const client=new Client({name:'results-policy-test',version:'1.0.0'})
  const [a,b]=InMemoryTransport.createLinkedPair()
  try {
    await mcp.server.connect(b)
    await client.connect(a)
    const read=await client.callTool({name:'provider_results_policy_get',arguments:{}})
    expect(JSON.stringify(read)).toContain('retention_days')
    const set=(enabled:boolean)=>client.callTool({name:'provider_results_policy_set',arguments:{request_id:requestId,enabled}})
    expect(JSON.stringify(await set(true))).toContain('cancelled')
    expect(JSON.stringify(await set(false))).toContain('updated')
    expect(calls).toEqual([{method:'GET',body:undefined},{method:'POST',body:{request_id:requestId,enabled:true}},
      {method:'POST',body:{request_id:requestId,enabled:false}}])
    expect(()=>runtime.setResultsPolicy!({request_id:'invalid',enabled:true})).toThrow()
    const invalid=await client.callTool({name:'provider_results_policy_set',arguments:{request_id:requestId,enabled:'yes'}})
    expect(invalid.isError).toBe(true)
    expect(calls).toHaveLength(3)
  } finally {
    await client.close()
    await mcp.close()
    await rm(root,{recursive:true,force:true})
  }
})
