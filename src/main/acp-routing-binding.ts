import {createHash} from 'node:crypto'
import type {AcpRoutingMetadata} from './dz23-acp-routing-metadata'

type RoutingDeclaration=Omit<AcpRoutingMetadata,'costSource'|'evidenceReference'> & {
  costSource:string
  evidenceReference:Readonly<{ref:string;costSource:string;usdPerDispatch:number}>
}

/** Candidate discovery order must not change the identity of an otherwise identical route. */
export function acpRouteDecisionDigest(candidates: readonly {profileId:string}[], route:unknown):string {
  if (!candidates.length || new Set(candidates.map(item=>item.profileId)).size !== candidates.length) {
    throw new Error('Invalid ACP route candidates')
  }
  const ordered=[...candidates].sort((a,b)=>a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0)
  return createHash('sha256').update(JSON.stringify({schema:1,policy:'acp-complexity-cost-v1',
    candidateProfileIds:ordered.map(item=>item.profileId),candidates:ordered,route})).digest('hex')
}

/** Bind consented routes to current declarations, including price validity. */
export function acpRoutingMetadataDigest(ids:readonly string[], metadata:readonly RoutingDeclaration[], now=Date.now()):string {
  if(!ids.length||new Set(ids).size!==ids.length) throw new Error('Invalid ACP route profile IDs')
  const records=[...ids].sort().map(id=>{
    const matches=metadata.filter(item=>item.profileId===id)
    const item=matches[0]
    if(matches.length!==1||!item||!Number.isFinite(Date.parse(item.validUntil))||Date.parse(item.validUntil)<=now) {
      throw new Error('ACP routing metadata is missing, duplicated or expired; review the route again')
    }
    return [item.profileId,item.declaredVendor,item.declaredModel,item.executableDigest??null,
      [...item.capabilities].sort(),[...item.supportedComplexity].sort(),item.costSource,item.usdPerDispatch,
      item.evidenceReference.ref,item.evidenceReference.costSource,item.evidenceReference.usdPerDispatch,item.validUntil]
  })
  return createHash('sha256').update(JSON.stringify([1,records])).digest('hex')
}
