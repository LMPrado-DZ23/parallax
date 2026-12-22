import { mkdtemp, mkdir, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthorizedProject } from './dz23-project-initialization'

const roots:string[]=[]
afterEach(async()=>{for(const root of roots.splice(0))await rm(root,{recursive:true,force:true})})

describe('registered project initialization scope',()=>{
  it('accepts only the registered, owner-selected real workspace and matching project id',async()=>{
    const root=await mkdtemp(join(tmpdir(),'parallax-project-init-'));roots.push(root)
    const selected=join(root,'selected');const other=join(root,'other');const alias=join(root,'alias')
    await mkdir(selected);await mkdir(other)
    await symlink(selected,alias,process.platform==='win32'?'junction':'dir')
    const context={registeredProjectId:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',selectedProjectId:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',registeredWorkspace:selected,selectedWorkspace:selected}
    const calls:unknown[]=[];const initialize=async(fields:unknown)=>{calls.push(fields);return {status:'initialized'}}
    await expect(initializeAuthorizedProject({project_id:context.registeredProjectId,workspace:alias,repository:'https://example.invalid/repo',branch:'feature/a'},context,initialize)).resolves.toEqual({status:'initialized'})
    expect(calls).toEqual([{project_id:context.registeredProjectId,workspace:await realpath(selected),repository:'https://example.invalid/repo',branch:'feature/a'}])
    await expect(initializeAuthorizedProject({project_id:context.registeredProjectId,workspace:other},context,initialize)).rejects.toThrow('requested workspace')
    await expect(initializeAuthorizedProject({project_id:'parallax-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'},context,initialize)).rejects.toThrow('not authorized')
    await expect(initializeAuthorizedProject({project_id:context.registeredProjectId},{...context,registeredWorkspace:other},initialize)).rejects.toThrow('registered project')
    expect(calls).toHaveLength(1)
  })
})
