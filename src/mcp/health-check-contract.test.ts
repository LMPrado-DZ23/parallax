import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it, vi } from 'vitest'
import { createParallaxServer } from './server'
import { createParallaxRuntimeBridge } from './runtime-bridge'
import type { ParallaxRuntimeBridge } from './runtime-bridge'

const target = {request_id:'123e4567-e89b-42d3-a456-426614174000',target:'openai:test',confirm_billable:true as const,
  base_url:'https://example.invalid/v1',auth_source:'key' as const,input_price_per_million_usd:1,output_price_per_million_usd:2}
const input = {targets:[target],confirm_billable:true as const,estimated_budget_usd:0.01}

it('publishes the bounded health check schema and dispatches only explicitly confirmed requests', async () => {
  const root = await mkdtemp(join(tmpdir(),'parallax-health-contract-'))
  const healthCheck = vi.fn(async () => ({status:'fixture'}))
  const deny = async (): Promise<never> => { throw new Error('External access disabled') }
  const app = createParallaxServer({env:{},dataDir:root,fetch:deny,openUrl:deny,
    runtimeBridge:{healthCheck} as unknown as ParallaxRuntimeBridge})
  const client = new Client({name:'health-contract-test',version:'1'})
  const [clientTransport,serverTransport] = InMemoryTransport.createLinkedPair()
  try {
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    const tool = (await client.listTools()).tools.find(item=>item.name==='health_check')!
    expect(tool.annotations).toMatchObject({readOnlyHint:false,openWorldHint:true})
    expect(tool.inputSchema.required).toEqual(expect.arrayContaining(['targets','confirm_billable','estimated_budget_usd']))
    for (const invalid of [{...input,confirm_billable:false},{...input,targets:[]},{...input,estimated_budget_usd:0.11},
      {...input,targets:[{...target,confirm_billable:false}]},{...input,targets:[{...target,auth_source:'auto'}]}]) {
      expect((await client.callTool({name:'health_check',arguments:invalid})).isError).toBe(true)
    }
    expect(healthCheck).not.toHaveBeenCalled()
    const result = await client.callTool({name:'health_check',arguments:input})
    expect(result.isError).not.toBe(true)
    expect(healthCheck).toHaveBeenCalledOnce()
    expect(healthCheck.mock.calls[0]).toEqual([input,expect.objectContaining({signal:expect.any(AbortSignal)})])
    const selection={...input,selection:{mode:'lowest_estimated_cost',max_targets:1}}
    expect((await client.callTool({name:'health_check',arguments:selection})).isError).not.toBe(true)
    expect(healthCheck.mock.calls[1]).toEqual([selection,expect.objectContaining({signal:expect.any(AbortSignal)})])
    expect((await client.callTool({name:'health_check',arguments:{...input,selection:{mode:'lowest_estimated_cost',max_targets:8}}})).isError).toBe(true)
    expect(healthCheck).toHaveBeenCalledTimes(2)
  } finally { await client.close(); await app.close(); await rm(root,{recursive:true,force:true}) }
})

it('forwards health checks to the authenticated local bridge with caller cancellation', async () => {
  const root = await mkdtemp(join(tmpdir(),'parallax-health-bridge-'))
  try {
    await writeFile(join(root,'dz23-mcp-runtime.json'),JSON.stringify({version:1,url:'http://127.0.0.1:43210',token:'a'.repeat(64)}))
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{"status":"fixture"}',{status:200}))
    const bridge = createParallaxRuntimeBridge(root,fetchImpl)
    const controller = new AbortController()
    await expect(bridge.healthCheck!(input,{signal:controller.signal})).resolves.toEqual({status:'fixture'})
    const [url,init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('http://127.0.0.1:43210/v1/providers/health-check')
    expect(JSON.parse(String(init?.body))).toEqual(input)
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${'a'.repeat(64)}`)
    controller.abort()
    expect(init?.signal?.aborted).toBe(true)
  } finally { await rm(root,{recursive:true,force:true}) }
})
