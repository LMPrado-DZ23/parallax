import {describe,expect,it} from 'vitest'
import {acpRouteDecisionDigest, acpRoutingMetadataDigest} from './acp-routing-binding'
import type {AcpRoutingMetadata} from './dz23-acp-routing-metadata'

const id=`parallax-acp-${'a'.repeat(32)}`
const metadata:AcpRoutingMetadata={profileId:id,declaredVendor:'Vendor',declaredModel:'Model',capabilities:['review','code'],
  supportedComplexity:[2,3],costSource:'operator_declared',usdPerDispatch:0.01,
  evidenceReference:{ref:'owner:price',costSource:'operator_declared',usdPerDispatch:0.01},validUntil:'2099-01-01T00:00:00.000Z'}

describe('ACP routing binding',()=>{
  it('binds the route and candidate declarations independently of discovery order',()=>{
    const candidates=[{profileId:'b',cost:2},{profileId:'a',cost:1}]
    const digest=acpRouteDecisionDigest(candidates,{executor:'a'})
    expect(acpRouteDecisionDigest([...candidates].reverse(),{executor:'a'})).toBe(digest)
    expect(acpRouteDecisionDigest([{profileId:'b',cost:3},candidates[1]!],{executor:'a'})).not.toBe(digest)
    expect(acpRouteDecisionDigest(candidates,{executor:'b'})).not.toBe(digest)
    expect(()=>acpRouteDecisionDigest([candidates[0]!,candidates[0]!],{})).toThrow()
  })
  it('is stable under capability ordering and changes with price or model',()=>{
    const original=acpRoutingMetadataDigest([id],[metadata],0)
    expect(acpRoutingMetadataDigest([id],[{...metadata,capabilities:['code','review']}],0)).toBe(original)
    expect(acpRoutingMetadataDigest([id],[{...metadata,declaredModel:'Other'}],0)).not.toBe(original)
    expect(acpRoutingMetadataDigest([id],[{...metadata,usdPerDispatch:0.02}],0)).not.toBe(original)
  })
  it('rejects missing, duplicate and expired declarations',()=>{
    expect(()=>acpRoutingMetadataDigest([id],[],0)).toThrow()
    expect(()=>acpRoutingMetadataDigest([id],[metadata,metadata],0)).toThrow()
    expect(()=>acpRoutingMetadataDigest([id],[metadata],Date.parse(metadata.validUntil))).toThrow()
    expect(()=>acpRoutingMetadataDigest([id,id],[metadata],0)).toThrow()
  })
})
