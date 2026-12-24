import { describe, expect, it, vi } from 'vitest'
import { runDz23McpModelVerification, validateDz23McpModelVerification } from './dz23-mcp-model-verification'

const valid={request_id:'123e4567-e89b-42d3-a456-426614174000',target:'openai:gpt-test',confirm_billable:true,
  base_url:'https://api.openai.com/v1',auth_source:'key',input_price_per_million_usd:1,output_price_per_million_usd:2}

describe('DZ23 MCP single-model verification boundary',()=>{
  it('requires one explicit provider:model target, positive declared rates and explicit credential source',()=>{
    expect(validateDz23McpModelVerification(valid)).toMatchObject({providerId:'openai',model:'gpt-test',authSource:'key',timeoutMs:15000,maxOutputTokens:128})
    for(const invalid of [
      {...valid,target:'openai'}, {...valid,target:'openai:gpt-test\nother'}, {...valid,auth_source:undefined},
      {...valid,confirm_billable:false}, {...valid,input_price_per_million_usd:0}, {...valid,unexpected:true},
      {...valid,target:'openai:gpt-test\u001b[31m'},
    ]) expect(()=>validateDz23McpModelVerification(invalid)).toThrow()
  })

  it('does not execute when consent is declined and executes once after consent',async()=>{
    const showConsent=vi.fn(async(_disclosure:{message:string;detail:string})=>false)
    const execute=vi.fn(async()=>({provider:'openai'}))
    await expect(runDz23McpModelVerification(valid,showConsent,execute)).resolves.toEqual({status:'cancelled'})
    expect(showConsent).toHaveBeenCalledOnce()
    expect(execute).not.toHaveBeenCalled()
    showConsent.mockResolvedValueOnce(true)
    await expect(runDz23McpModelVerification(valid,showConsent,execute)).resolves.toEqual({status:'verified',result:{provider:'openai'}})
    expect(execute).toHaveBeenCalledOnce()
    expect(showConsent.mock.calls[1][0].detail).toContain('até 128 de saída')
  })

  it('shows the actual selected output cap in the native consent estimate',async()=>{
    const showConsent=vi.fn(async(_disclosure:{message:string;detail:string})=>false)
    await runDz23McpModelVerification({...valid,max_output_tokens:32},showConsent,async()=>({ok:true}))
    expect(showConsent.mock.calls[0][0].detail).toContain('até 32 de saída')
    expect(showConsent.mock.calls[0][0].detail).toContain('chave de API')
    expect(showConsent.mock.calls[0][0].detail).toContain('15000 ms')
    const oauthConsent=vi.fn(async(_disclosure:{message:string;detail:string})=>false)
    await runDz23McpModelVerification({...valid,auth_source:'oauth',timeout_ms:3000},oauthConsent,async()=>({ok:true}))
    expect(oauthConsent.mock.calls[0][0].detail).toContain('OAuth conectado')
    expect(oauthConsent.mock.calls[0][0].detail).toContain('3000 ms')
  })

  it('passes cancellation to execution and rejects cancellation before starting it',async()=>{
    const controller=new AbortController()
    const execute=vi.fn(async(_request:unknown,signal?:AbortSignal)=>({sameSignal:signal===controller.signal}))
    await expect(runDz23McpModelVerification(valid,async()=>true,execute,controller.signal))
      .resolves.toEqual({status:'verified',result:{sameSignal:true}})
    expect(execute).toHaveBeenCalledOnce()

    const cancelled=new AbortController()
    const notStarted=vi.fn(async()=>({ok:true}))
    await expect(runDz23McpModelVerification(valid,async()=>{cancelled.abort();return true},notStarted,cancelled.signal))
      .rejects.toMatchObject({name:'AbortError'})
    expect(notStarted).not.toHaveBeenCalled()
  })
})
