import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { startDz23McpRuntimeBridge } from '../main/dz23-mcp-runtime-bridge'
import { createProviderBridgeHost } from '../main/provider-bridge-host'
import { publicStoredResultList } from '../main/provider-bridge-argument-policy'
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
      analyzeFindings:input=>host.call('review_analyze',input.findings),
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
      const finding={severity:'high',file:'src/example.ts',line:12,evidence:'Observed issue'}
      const analysis=await client.callTool({name:'review_analyze',arguments:{findings:[finding,finding]}})
      expect(analysis.isError,JSON.stringify(analysis.content)).not.toBe(true)
      const analyzed=JSON.parse((analysis.content as Array<{text:string}>)[0].text)
      expect(analyzed).toMatchObject({ok:true,result:{total:1,findings:[{line_status:'unchecked'}]}})
      const invalid=await client.callTool({name:'review_analyze',arguments:{findings:[]}})
      expect(invalid.isError).toBe(true)
    } finally {
      await client.close()
      await parallax.close()
      await runtime.close()
      await host.shutdown()
      await rm(root,{recursive:true,force:true})
    }
  },120_000)
})

describe('MCP stored result read through local sidecar',()=>{
  const python=availablePython()
  it.skipIf(!python)('returns only the requested result after simulated owner consent',async()=>{
    const root=await mkdtemp(path.join(os.tmpdir(),'parallax-result-e2e-'))
    const host=createProviderBridgeHost({userData:root,integrationDir:path.resolve('integrations/provider-bridge'),pythonExecutable:python!,requestTimeoutMs:90_000})
    const unused=async()=>{throw new Error('Unexpected runtime operation')}
    let consent=false
    let reads=0
    const runtime=await startDz23McpRuntimeBridge({dataDir:root,listProjects:unused,listCliInventory:unused,
      listAcpProfiles:unused,providerInventory:unused,listDesktopTargets:unused,changeDesktopTarget:unused,
      providerCatalog:unused,providerGatewayStatus:unused,beginProviderOAuth:unused,cancelProviderOAuth:unused,
      listMissions:unused,missionStatus:unused,startAcpMission:unused,pauseMission:unused,resumeMission:unused,cancelMission:unused,
      listStoredResults:async input=>!consent ? {request_id:input.request_id,status:'cancelled'}
        : {request_id:input.request_id,status:'listed',...publicStoredResultList(await host.call('results_status'))},
      saveStoredResult:async input=>{
        if (!consent) return {request_id:input.request_id,status:'cancelled'}
        const result=await host.call('results_save',input.job_id,input.agent,input.content) as {ok:boolean;result?:{id:string}}
        if (!result.ok || !result.result) throw new Error('Save failed')
        return {request_id:input.request_id,status:'saved',result_id:result.result.id}
      },
      deleteStoredResult:async input=>{
        if (!consent) return {request_id:input.request_id,status:'cancelled'}
        const result=await host.call('results_delete',input.result_id) as {ok:boolean}
        if (!result.ok) throw new Error('Deletion failed')
        return {...input,status:'deleted'}
      },
      exportStoredResult:async input=>{
        if (!consent) return {request_id:input.request_id,status:'cancelled'}
        const response=await host.call('results_export',input.result_id) as {ok:boolean;result?:{id:string;content:string}}
        if (!response.ok || response.result?.id!==input.result_id) throw new Error('Export unavailable')
        return {request_id:input.request_id,status:'exported',result_id:input.result_id,content:response.result.content}
      },
      readStoredResult:async input=>{
        if (!consent) return {request_id:input.request_id,status:'cancelled'}
        reads++
        const response=await host.call('results_read',input.result_id) as {ok:boolean;result?:{id:string;content:string}}
        if (!response.ok || response.result?.id!==input.result_id) throw new Error('Result unavailable')
        return {request_id:input.request_id,status:'read',result_id:input.result_id,content:response.result.content}
      }})
    const parallax=createParallaxServer({dataDir:root,env:{}})
    const client=new Client({name:'result-read-integration',version:'1.0.0'})
    try {
      await host.call('results_set_enabled',true)
      const saved=await host.call('results_save','fixture-job','fixture-agent','Local integration result') as {ok:boolean;result:{id:string}}
      expect(saved.ok).toBe(true)
      const [clientSide,serverSide]=InMemoryTransport.createLinkedPair()
      await parallax.server.connect(serverSide)
      await client.connect(clientSide)
      const args={name:'provider_result_read',arguments:{result_id:saved.result.id}}
      const deniedList=await client.callTool({name:'provider_results_list',arguments:{}})
      expect(JSON.stringify(deniedList.content)).toContain('cancelled')
      expect(JSON.stringify(deniedList.content)).not.toContain(saved.result.id)
      const cancelled=await client.callTool(args)
      expect(JSON.stringify(cancelled.content)).toContain('cancelled')
      expect(JSON.stringify(cancelled.content)).not.toContain('Local integration result')
      expect(reads).toBe(0)
      consent=true
      const listed=await client.callTool({name:'provider_results_list',arguments:{}})
      expect(listed.isError).not.toBe(true)
      expect(JSON.stringify(listed.content)).toContain(saved.result.id)
      expect(JSON.stringify(listed.content)).not.toContain('Local integration result')
      const result=await client.callTool(args)
      expect(result.isError,JSON.stringify(result.content)).not.toBe(true)
      expect(JSON.stringify(result.content)).toContain('Local integration result')
      expect(reads).toBe(1)
      const exportArgs={name:'provider_result_export',arguments:{result_id:saved.result.id}}
      consent=false
      expect(JSON.stringify((await client.callTool(exportArgs)).content)).toContain('cancelled')
      consent=true
      const exported=await client.callTool(exportArgs)
      expect(exported.isError,JSON.stringify(exported.content)).not.toBe(true)
      expect(JSON.stringify(exported.content)).toContain('Local integration result')

      consent=false
      const deleteArgs={name:'provider_result_delete',arguments:{result_id:saved.result.id}}
      const cancelledDelete=await client.callTool(deleteArgs)
      expect(JSON.stringify(cancelledDelete.content)).toContain('cancelled')
      expect(await host.call('results_read',saved.result.id)).toMatchObject({ok:true})
      consent=true
      const deleted=await client.callTool(deleteArgs)
      expect(deleted.isError).not.toBe(true)
      expect(JSON.stringify(deleted.content)).toContain('deleted')
      const after=await host.call('results_status') as {items:unknown[]}
      expect(after.items).toHaveLength(0)
      const saveArgs={name:'provider_result_save',arguments:{job_id:'fixture-job',agent:'fixture-agent',content:'New local result'}}
      consent=false
      expect(JSON.stringify((await client.callTool(saveArgs)).content)).toContain('cancelled')
      expect((await host.call('results_status') as {items:unknown[]}).items).toHaveLength(0)
      consent=true
      const stored=await client.callTool(saveArgs)
      expect(stored.isError,JSON.stringify(stored.content)).not.toBe(true)
      expect(JSON.stringify(stored.content)).toContain('saved')
      expect((await host.call('results_status') as {items:unknown[]}).items).toHaveLength(1)
      const invalid=await client.callTool({name:'provider_result_save',arguments:{...saveArgs.arguments,content:'é'.repeat(131073)}})
      expect(invalid.isError).toBe(true)

    } finally {
      await client.close(); await parallax.close(); await runtime.close(); await host.shutdown()
      await rm(root,{recursive:true,force:true})
    }
  },240_000)
})
