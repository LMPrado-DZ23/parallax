import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { projectStagedProposalManifest, readStagedProposalPart } from './dz23-mcp-staged-proposals'

const sha=(value:string)=>createHash('sha256').update(value).digest('hex')
const projectId='project-workspace-a'
const missionId='mission-a'
const proposals=[{task_id:'task-a',title:'Update source',changes:[{path:'src/a.ts',baseSha256:sha('before'),stagedSha256:sha('after'),content:'after',baseContent:'before'}]}]
const fixture={project_id:projectId,mission_id:missionId,plan_hash:sha('plan'),proposal_digest:sha(JSON.stringify(proposals)),proposals}

describe('MCP staged proposal projection',()=>{
  it.each(['src/file.ts:stream','src/CON.txt','src/file. ','src/line\nfeed'])('rejects nonportable path %s',path=>{
    const invalid=[{...proposals[0],changes:[{...proposals[0]!.changes[0],path}]}]
    expect(()=>projectStagedProposalManifest({...fixture,proposals:invalid,proposal_digest:sha(JSON.stringify(invalid))},projectId,missionId)).toThrow('invalid')
  })

  it('rejects cross-task paths that collide on Windows or after Unicode normalization',()=>{
    const first={...proposals[0]!,changes:[{...proposals[0]!.changes[0]!,path:'src/café.ts'}]}
    const second={...first,task_id:'task-b',changes:[{...first.changes[0]!,path:'SRC/cafe\u0301.ts'}]}
    const collision=[first,second]
    expect(()=>projectStagedProposalManifest({...fixture,proposals:collision,proposal_digest:sha(JSON.stringify(collision))},projectId,missionId)).toThrow('invalid')
  })
  it('returns bounded metadata and individually readable hashed content without paths or content in the manifest',()=>{
    const manifest=projectStagedProposalManifest(fixture,projectId,missionId)
    expect(manifest).toMatchObject({project_id:projectId,mission_id:missionId,proposal_digest:fixture.proposal_digest,
      proposals:[{task_id:'task-a',changes:[{path:'src/a.ts',base_bytes:6,staged_bytes:5}]}]})
    expect(JSON.stringify(manifest)).not.toContain('before')
    expect(JSON.stringify(manifest)).not.toContain('after')
    expect(readStagedProposalPart(fixture,projectId,missionId,{task_id:'task-a',path:'src/a.ts',part:'base'}).content_base64).toBe(Buffer.from('before').toString('base64'))
    expect(readStagedProposalPart(fixture,projectId,missionId,{task_id:'task-a',path:'src/a.ts',part:'proposal'}).content_base64).toBe(Buffer.from('after').toString('base64'))
  })

  it('rejects project mismatch, digest mismatch, changed content, and unsafe paths',()=>{
    expect(()=>projectStagedProposalManifest(fixture,'project-workspace-b',missionId)).toThrow('invalid')
    expect(()=>projectStagedProposalManifest({...fixture,proposal_digest:sha('wrong')},projectId,missionId)).toThrow('digest')
    const changed={...fixture,proposals:[{...proposals[0],changes:[{...proposals[0].changes[0],content:'tampered'}]}]}
    expect(()=>projectStagedProposalManifest(changed,projectId,missionId)).toThrow('invalid')
    const unsafeChanges=[{...proposals[0].changes[0],path:'../outside'}]
    const unsafeProposals=[{...proposals[0],changes:unsafeChanges}]
    expect(()=>projectStagedProposalManifest({...fixture,proposals:unsafeProposals,proposal_digest:sha(JSON.stringify(unsafeProposals))},projectId,missionId)).toThrow('invalid')
  })

  it('represents a mission with no task state as an empty proposal manifest',()=>{
    const empty=projectStagedProposalManifest({project_id:projectId,mission_id:missionId,plan_hash:null,proposals:[]},projectId,missionId)
    expect(empty.proposals).toEqual([])
    expect(empty.proposal_digest).toBe(sha('[]'))
  })

  it('replaces control characters in projected proposal titles',()=>{
    const unsafeProposals=[{...proposals[0],title:'line\nbreak\u0000\tend\u007f'}]
    const unsafeFixture={...fixture,proposals:unsafeProposals,proposal_digest:sha(JSON.stringify(unsafeProposals))}
    expect(projectStagedProposalManifest(unsafeFixture,projectId,missionId).proposals[0]?.title).toBe('line break  end ')
  })
})
