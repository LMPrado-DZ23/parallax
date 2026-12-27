import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { startDz23McpRuntimeBridge } from '../main/dz23-mcp-runtime-bridge'
import { createProviderBridgeHost } from '../main/provider-bridge-host'
import { createParallaxServer } from './server'

function availablePython(): string | null {
  try {
    const python=execFileSync(process.platform==='win32'?'where.exe':'which',['python'],{encoding:'utf8'}).split(/\r?\n/).find(p=>path.isAbsolute(p))
    return python && spawnSync(python,['-c','import flask, httpx'],{stdio:'ignore'}).status===0 ? python : null
  } catch { return null }
}

describe('MCP review synthesis through desktop and local sidecar',()=>{
  const python=availablePython()
  it.skipIf(!python)('preserves disagreement without contacting a model',async()=>{
    const root=await mkdtemp(path.join(os.tmpdir(),'parallax-review-e2e-'))
    const host=createProviderBridgeHost({userData:root,integrationDir:path.resolve('integrations/provider-bridge'),pythonExecutable:python!})
    const unused=async()=>{throw new Error('Unexpected runtime operation')}
    const runtime=await startDz23McpRuntimeBridge({dataDir:root,listProjects:unused,listCliInventory:unused,
      listAcpProfiles:unused,providerInventory:unused,listDesktopTargets:unused,changeDesktopTarget:unused,
      providerCatalog:unused,providerGatewayStatus:unused,beginProviderOAuth:unused,cancelProviderOAuth:unused,
      listMissions:unused,missionStatus:unused,startAcpMission:unused,pauseMission:unused,resumeMission:unused,cancelMission:unused,
      synthesizeReviews:input=>host.call('review_synthesize',input.opinions)})
    const parallax=createParallaxServer({dataDir:root,env:{}})
    const client=new Client({name:'review-integration-test',version:'1.0.0'})
    try {
      const [clientSide,serverSide]=InMemoryTransport.createLinkedPair()
      await parallax.server.connect(serverSide)
      await client.connect(clientSide)
      const result=await client.callTool({name:'review_synthesize',arguments:{opinions:[
        {reviewer:'implementation',verdict:'approve'},{reviewer:'audit',verdict:'reject'},
      ]}})
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
      const content=result.content as Array<{type:string;text?:string}>
      const body=JSON.parse(content[0].text!) as {ok:boolean;result:unknown}
      expect(body).toMatchObject({ok:true,result:{decision:'divergent',auto_merge:false}})
    } finally {
      await client.close()
      await parallax.close()
      await runtime.close()
      await host.shutdown()
      await rm(root,{recursive:true,force:true})
    }
  },120_000)
})
