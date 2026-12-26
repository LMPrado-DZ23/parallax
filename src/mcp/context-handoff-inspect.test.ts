import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { buildPortableContextHandoff, serializePortableContextHandoff } from '../main/context-handoff'
import { createParallaxServer } from './server'

it('inspects portable context over MCP without exposing content or contacting providers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parallax-context-mcp-'))
  const fetch = vi.fn(async ():Promise<never> => { throw new Error('Network disabled') })
  const app = createParallaxServer({env:{}, dataDir:dir, fetch, openUrl:fetch})
  const client = new Client({name:'context-test', version:'1'})
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  try {
    await app.server.connect(serverTransport)
    await client.connect(clientTransport)
    const created = await client.callTool({name:'context_handoff_create', arguments:{objective:'Review change',
      base_sha:'a'.repeat(40),allowed_files:['src/example.ts'],diff:'+private context'}})
    expect(created.isError).not.toBe(true)
    if (!Array.isArray(created.content)) throw new Error('Expected context content')
    const block = created.content[0]
    if (block?.type !== 'text') throw new Error('Expected context JSON')
    const generated = JSON.parse(block.text)
    expect(generated).toMatchObject({schema:'ai_bridge.handoff/v2',handoff_mode:'HANDOFF_CONTEXT_ONLY',destination:''})
    const roundTrip = await client.callTool({name:'context_handoff_inspect', arguments:{json:block.text}})
    expect(roundTrip.isError).not.toBe(true)
    expect(JSON.stringify(roundTrip)).toContain(generated.sha256)
    expect(JSON.stringify(roundTrip)).not.toContain('private context')
    const altered = await client.callTool({name:'context_handoff_inspect', arguments:{json:JSON.stringify({...generated, diff:'+changed'})}})
    expect(altered.isError).toBe(true)
    const rejected = await client.callTool({name:'context_handoff_create', arguments:{objective:'Review',base_sha:'',allowed_files:['.env']}})
    expect(rejected.isError).toBe(true)
    const payload = buildPortableContextHandoff({objective:'Review change', baseSha:'a'.repeat(40),
      allowedFiles:['src/example.ts'], diff:'+private context'})
    const json = serializePortableContextHandoff(payload)
    const valid = await client.callTool({name:'context_handoff_inspect', arguments:{json}})
    expect(valid.isError).not.toBe(true)
    expect(JSON.stringify(valid)).toContain(payload.sha256)
    expect(JSON.stringify(valid)).not.toContain('private context')
    const invalid = await client.callTool({name:'context_handoff_inspect', arguments:{json:JSON.stringify({...payload, objective:'changed'})}})
    expect(invalid.isError).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await client.close()
    await app.close()
    await rm(dir,{recursive:true,force:true})
  }
})
