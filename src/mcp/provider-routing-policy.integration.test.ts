import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { startDz23McpRuntimeBridge } from '../main/dz23-mcp-runtime-bridge'
import { createParallaxRuntimeBridge } from './runtime-bridge'
import { createParallaxServer } from './server'

it('routes policy reads and confirmed writes through the authenticated local bridge', async () => {
  const root=await mkdtemp(join(tmpdir(),'parallax-routing-'))
  let policy={allow_fallback:false,max_attempts:1}
  let consent=false
  let writes=0
  const bridge=await startDz23McpRuntimeBridge({dataDir:root,
    listProjects:async()=>[],listCliInventory:async()=>[],listAcpProfiles:async()=>[],
    providerInventory:async()=>({}),listDesktopTargets:async()=>({}),changeDesktopTarget:async()=>({}),
    providerCatalog:async()=>({}),providerGatewayStatus:async()=>({}),
    beginProviderOAuth:async()=>({}),cancelProviderOAuth:async()=>({}),
    listMissions:async()=>({}),missionStatus:async()=>({}),startAcpMission:async()=>({}),
    pauseMission:async()=>({}),resumeMission:async()=>({}),cancelMission:async()=>({}),
    routingStatus:async()=>({policy,secret:'private'}),
    setRoutingPolicy:async(input,control)=>{
      control.signal.throwIfAborted()
      if (!consent) return {request_id:input.request_id,status:'cancelled'}
      writes++
      policy={allow_fallback:input.allow_fallback,max_attempts:input.max_attempts}
      return {request_id:input.request_id,status:'updated',policy,secret:'private'}
    },
  })
  const mcp=createParallaxServer({env:{},dataDir:root,runtimeBridge:createParallaxRuntimeBridge(root)})
  const client=new Client({name:'routing-test',version:'1.0.0'})
  const [a,b]=InMemoryTransport.createLinkedPair()
  try {
    await mcp.server.connect(b)
    await client.connect(a)
    const read=()=>client.callTool({name:'provider_routing_policy_get',arguments:{}})
    const input={request_id:'123e4567-e89b-42d3-a456-426614174000',allow_fallback:true,max_attempts:3}
    const write=()=>client.callTool({name:'provider_routing_policy_set',arguments:input})
    const payload=(response:Awaited<ReturnType<typeof read>>)=> {
      if (!Array.isArray(response.content)) throw new Error('Expected MCP content array')
      return JSON.parse((response.content[0] as {text:string}).text)
    }
    expect(payload(await read())).toEqual({policy:{allow_fallback:false,max_attempts:1}})
    expect(JSON.stringify(await write())).toContain('cancelled')
    expect(writes).toBe(0)
    consent=true
    expect(JSON.stringify(await write())).toContain('updated')
    expect(writes).toBe(1)
    const result=JSON.stringify(await read())
    expect(payload(await read())).toEqual({policy:{allow_fallback:true,max_attempts:3}})
    expect(result).not.toContain('private')
    const descriptor=JSON.parse(await readFile(bridge.descriptorPath,'utf8')) as {url:string;token:string}
    const url=descriptor.url+'/v1/providers/routing-policy'
    expect((await fetch(url)).status).toBe(401)
    const invalid=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+descriptor.token,'content-type':'application/json'},
      body:JSON.stringify({...input,allow_fallback:false})})
    expect(invalid.status).toBe(400)
    expect(writes).toBe(1)
  } finally {
    await client.close()
    await mcp.close()
    await bridge.close()
    await rm(root,{recursive:true,force:true})
  }
})
