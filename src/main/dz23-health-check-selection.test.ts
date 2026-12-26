import { describe, expect, it, vi } from 'vitest'
import { selectDz23HealthCheckTargets } from './dz23-health-check-selection'
import { createDz23HealthCheckSession } from './dz23-mcp-health-check'
import type { HealthCheckReceiptStore } from './dz23-mcp-health-check-receipts'

const candidate=(n:number,price:number)=>({
  request_id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,
  target:`openai:model-${n}`,confirm_billable:true,base_url:'https://api.openai.com/v1',auth_source:'key',
  input_price_per_million_usd:price,output_price_per_million_usd:price,max_output_tokens:100,
})
const batch=()=>({targets:[candidate(1,10),candidate(2,2),candidate(3,1)],
  confirm_billable:true,estimated_budget_usd:0.0004,
  selection:{mode:'lowest_estimated_cost',max_targets:2}})

describe('explicit health check selection',()=>{
  it('selects the cheapest eligible supplied candidates within the count and budget',()=>{
    expect(selectDz23HealthCheckTargets(batch())).toEqual({
      targets:[candidate(3,1),candidate(2,2)],confirm_billable:true,estimated_budget_usd:0.0004,
    })
    expect(selectDz23HealthCheckTargets({...batch(),estimated_budget_usd:0.00015})).toEqual({
      targets:[candidate(3,1)],confirm_billable:true,estimated_budget_usd:0.00015,
    })
  })
  it('fails closed for invalid candidates, duplicates, limits and insufficient budget',()=>{
    for(const input of [
      {...batch(),selection:{mode:'lowest_estimated_cost',max_targets:8}},
      {...batch(),selection:{mode:'automatic',max_targets:1}},
      {...batch(),targets:[candidate(1,1),candidate(1,2)]},
      {...batch(),targets:[{...candidate(1,1),auth_source:'auto'}]},
      {...batch(),targets:[{...candidate(1,1),output_price_per_million_usd:0}]},
      {...batch(),confirm_billable:false},
      {...batch(),estimated_budget_usd:0.00001},
    ]) expect(()=>selectDz23HealthCheckTargets(input)).toThrow()
  })
  it('uses the existing consent and receipt path for the selected targets only',async()=>{
    const store:HealthCheckReceiptStore={run:async(_binding,operation)=>operation()}
    const session=createDz23HealthCheckSession(store)
    const execute=vi.fn()
    const consent=vi.fn(async()=>false)
    expect(await session(batch(),consent,execute)).toEqual({status:'cancelled',results:[]})
    expect(consent).toHaveBeenCalledOnce()
    expect(consent.mock.calls).toHaveLength(1)
    expect(execute).not.toHaveBeenCalled()
    const approved=vi.fn(async()=>true)
    await session(batch(),approved,execute)
    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls.map(([target])=>target.model)).toEqual(['model-3','model-2'])
  })
  it('preserves the existing explicit target format',()=>{
    const {selection:_,...explicit}=batch()
    expect(selectDz23HealthCheckTargets(explicit)).toBe(explicit)
  })
})
