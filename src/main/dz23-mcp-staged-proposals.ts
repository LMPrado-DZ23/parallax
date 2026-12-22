import { createHash } from 'node:crypto'

const ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const SHA256 = /^[a-f0-9]{64}$/
const FILE_BYTES = 256 * 1024
const TOTAL_BYTES = 1024 * 1024

type Change = {path:string;baseSha256:string;stagedSha256:string;content:string;baseContent?:string}
type Proposal = {task_id:string;title:string;changes:Change[]}

function digest(value:string|Buffer):string { return createHash('sha256').update(value).digest('hex') }

function safeTitle(value:string):string {
  return Array.from(value,character=>{
    const codePoint=character.codePointAt(0) ?? 0
    return codePoint<0x20||codePoint===0x7f?' ':character
  }).join('')
}

function checkedManifest(value:unknown,projectId:string,missionId:string):{proposal_digest:string;proposals:Proposal[]} {
  if (!value||typeof value!=='object'||Array.isArray(value)) throw new Error('DZ23 staged proposal response is invalid')
  const raw=value as Record<string,unknown>
  const emptyDigest=digest('[]')
  const proposalDigest=raw.proposal_digest===undefined&&Array.isArray(raw.proposals)&&raw.proposals.length===0?emptyDigest:raw.proposal_digest
  if (Object.keys(raw).some(key=>!['project_id','mission_id','plan_hash','proposal_digest','proposals'].includes(key))
      || raw.project_id!==projectId||raw.mission_id!==missionId||!SHA256.test(String(proposalDigest))
      || (raw.plan_hash!==null&&raw.plan_hash!==undefined&&!SHA256.test(String(raw.plan_hash)))
      || !Array.isArray(raw.proposals)||raw.proposals.length>30) throw new Error('DZ23 staged proposal response is invalid')
  let stagedTotal=0,baseTotal=0
  const proposals:Proposal[]=[]
  const taskIds=new Set<string>()
  for (const candidate of raw.proposals) {
    if (!candidate||typeof candidate!=='object'||Array.isArray(candidate)) throw new Error('DZ23 staged proposal response is invalid')
    const item=candidate as Record<string,unknown>
    if (Object.keys(item).some(key=>!['task_id','title','changes'].includes(key))||typeof item.task_id!=='string'||!ID.test(item.task_id)
        || taskIds.has(item.task_id)||typeof item.title!=='string'||item.title.length>200||!Array.isArray(item.changes)||item.changes.length>128) throw new Error('DZ23 staged proposal response is invalid')
    taskIds.add(item.task_id)
    const paths=new Set<string>()
    const changes:Change[]=[]
    for (const candidateChange of item.changes) {
      if (!candidateChange||typeof candidateChange!=='object'||Array.isArray(candidateChange)) throw new Error('DZ23 staged proposal response is invalid')
      const change=candidateChange as Record<string,unknown>
      const safePath=typeof change.path==='string'&&change.path.length<=4096&&!change.path.includes('\\')&&!change.path.includes('\0')
        && !change.path.startsWith('/')&&!/^[A-Za-z]:/.test(change.path)&&change.path.split('/').every(part=>part!==''&&part!=='.'&&part!=='..')
      if (Object.keys(change).some(key=>!['path','baseSha256','stagedSha256','content','baseContent'].includes(key))||!safePath
          || typeof change.content!=='string'||!SHA256.test(String(change.baseSha256))||!SHA256.test(String(change.stagedSha256))) throw new Error('DZ23 staged proposal response is invalid')
      if (paths.has(change.path as string)) throw new Error('DZ23 staged proposal response is invalid')
      paths.add(change.path as string)
      const stagedBytes=Buffer.byteLength(change.content,'utf8')
      stagedTotal+=stagedBytes
      if (stagedBytes>FILE_BYTES||stagedTotal>TOTAL_BYTES||digest(change.content)!==change.stagedSha256) throw new Error('DZ23 staged proposal response is invalid')
      let baseContent:string|undefined
      if (change.baseContent!==undefined) {
        if (typeof change.baseContent!=='string') throw new Error('DZ23 staged proposal response is invalid')
        const baseBytes=Buffer.byteLength(change.baseContent,'utf8')
        baseTotal+=baseBytes
        if (baseBytes>FILE_BYTES||baseTotal>TOTAL_BYTES||digest(change.baseContent)!==change.baseSha256) throw new Error('DZ23 staged proposal response is invalid')
        baseContent=change.baseContent
      }
      changes.push({path:change.path as string,baseSha256:change.baseSha256 as string,stagedSha256:change.stagedSha256 as string,content:change.content,...(baseContent===undefined?{}:{baseContent})})
    }
    proposals.push({task_id:item.task_id,title:item.title.slice(0,200),changes})
  }
  if (digest(JSON.stringify(proposals))!==proposalDigest) throw new Error('DZ23 staged proposal digest is invalid')
  return {proposal_digest:proposalDigest as string,proposals}
}

export function projectStagedProposalManifest(value:unknown,projectId:string,missionId:string) {
  const {proposal_digest,proposals}=checkedManifest(value,projectId,missionId)
  return {project_id:projectId,mission_id:missionId,proposal_digest,
    proposals:proposals.map(proposal=>({task_id:proposal.task_id,title:safeTitle(proposal.title),
      changes:proposal.changes.map(change=>({path:change.path,baseSha256:change.baseSha256,stagedSha256:change.stagedSha256,
        base_bytes:change.baseContent===undefined?null:Buffer.byteLength(change.baseContent,'utf8'),staged_bytes:Buffer.byteLength(change.content,'utf8')}))}))}
}

export function readStagedProposalPart(value:unknown,projectId:string,missionId:string,input:{task_id:string;path:string;part:'base'|'proposal'}) {
  const {proposal_digest,proposals}=checkedManifest(value,projectId,missionId)
  const change=proposals.find(proposal=>proposal.task_id===input.task_id)?.changes.find(item=>item.path===input.path)
  if (!change) throw new Error('The staged proposal file is no longer available; read the proposal manifest again.')
  const content=input.part==='base'?change.baseContent:change.content
  if (content===undefined) throw new Error('The staged proposal has no captured base content for this file.')
  const bytes=Buffer.from(content,'utf8')
  return {project_id:projectId,mission_id:missionId,task_id:input.task_id,path:change.path,part:input.part,
    sha256:input.part==='base'?change.baseSha256:change.stagedSha256,proposal_digest,byte_length:bytes.byteLength,content_base64:bytes.toString('base64')}
}
