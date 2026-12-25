import { describe, expect, it, vi } from 'vitest'
import { createDz23HealthCheckSession, planDz23HealthCheck, runDz23HealthCheck } from './dz23-mcp-health-check'
import { createDz23HealthCheckReceiptStore } from './dz23-mcp-health-check-receipts'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const target = (id:string, model:string) => ({request_id:`00000000-0000-4000-8000-${id.padStart(12,'0')}`,
  target:`openai:${model}`, confirm_billable:true, base_url:'https://api.openai.com/v1', auth_source:'key',
  input_price_per_million_usd:1, output_price_per_million_usd:2, max_output_tokens:128})
const batch = () => ({targets:[target('1','one'),target('2','two')],confirm_billable:true,estimated_budget_usd:0.01})
const verified = {provider:'openai',model:'one',verified_at:'2026-01-01T00:00:00Z',latency_ms:1,estimated_cost_usd:0,expected_reply:true}

describe('collective model health check', () => {
  it('reuses a completed receipt after reconstructing the session', async () => {
    const dir=await mkdtemp(join(tmpdir(),'parallax-health-'))
    try {
      const consent=vi.fn(async()=>true), execute=vi.fn(async(request:{providerId:string;model:string})=>({provider:request.providerId,model:request.model,verified_at:'2026-01-01T00:00:00Z',latency_ms:1,estimated_cost_usd:0,expected_reply:true}))
      const first=createDz23HealthCheckSession(createDz23HealthCheckReceiptStore(dir))
      const second=createDz23HealthCheckSession(createDz23HealthCheckReceiptStore(dir))
      const result=await first(batch(),consent,execute)
      expect(await second(batch(),consent,execute)).toEqual(result)
      expect(consent).toHaveBeenCalledTimes(1)
      expect(execute).toHaveBeenCalledTimes(2)
      await expect(second({...batch(),estimated_budget_usd:0.02},consent,execute)).rejects.toThrow(/conflict/)
    } finally { await rm(dir,{recursive:true,force:true}) }
  })
  it('rejects duplicate targets, duplicate request IDs, unknown fields and insufficient budgets', () => {
    expect(() => planDz23HealthCheck({...batch(),targets:[target('1','one'),target('2','one')]})).toThrow(/Duplicate/)
    expect(() => planDz23HealthCheck({...batch(),targets:[target('1','one'),target('1','two')]})).toThrow(/Duplicate/)
    expect(() => planDz23HealthCheck({...batch(),extra:true})).toThrow()
    expect(() => planDz23HealthCheck({...batch(),estimated_budget_usd:0.00001})).toThrow(/budget/)
  })
  it('never dispatches without consent', async () => {
    const execute=vi.fn()
    expect(await runDz23HealthCheck(batch(),async()=>false,execute)).toEqual({status:'cancelled',results:[]})
    expect(execute).not.toHaveBeenCalled()
  })
  it('retains partial results without retrying failed targets', async () => {
    const execute=vi.fn().mockResolvedValueOnce(verified).mockRejectedValueOnce(new Error('provider failed'))
    const consent=vi.fn(async()=>true)
    const result=await runDz23HealthCheck(batch(),consent,execute)
    expect(consent).toHaveBeenCalledTimes(1)
    expect(execute).toHaveBeenCalledTimes(2)
    expect(result).toEqual({status:'completed',results:[{target:'openai:one',status:'verified',result:verified}, {target:'openai:two',status:'failed'}]})
  })
  it('stops dispatching after cancellation', async () => {
    const controller=new AbortController()
    const execute=vi.fn(async()=>{controller.abort();return verified})
    const result=await runDz23HealthCheck(batch(),async()=>true,execute,controller.signal)
    expect(result.status).toBe('cancelled')
    expect(result.results).toHaveLength(1)
    expect(execute).toHaveBeenCalledTimes(1)
  })
})
