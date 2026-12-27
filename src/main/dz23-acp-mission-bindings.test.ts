import { mkdir, mkdtemp, readFile, readdir, rmdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Dz23AcpMissionBindings } from './dz23-acp-mission-bindings'

const roots: string[] = []
async function store() {
  const root = await mkdtemp(join(tmpdir(), 'parallax-acp-bindings-'))
  roots.push(root)
  return { root, file: join(root, 'state', 'bindings.json'), bindings: new Dz23AcpMissionBindings(join(root, 'state', 'bindings.json')) }
}
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

describe('Dz23AcpMissionBindings', () => {
  it('preserves oversized binding stores without reading unbounded content', async () => {
    const {file,bindings}=await store()
    await mkdir(join(file,'..'),{recursive:true})
    const content=' '.repeat(256*1024+1)
    await writeFile(file,content)
    await expect(bindings.get('project-a','mission-a')).rejects.toThrow(/bounded regular file/)
    expect(await readFile(file,'utf8')).toBe(content)
  })

  it.skipIf(process.platform==='win32')('rejects symlinked binding stores',async()=>{
    const {root,file,bindings}=await store()
    await mkdir(join(file,'..'),{recursive:true})
    const target=join(root,'other.json')
    await writeFile(target,'{"version":3,"bindings":[]}')
    await symlink(target,file)
    await expect(bindings.get('project-a','mission-a')).rejects.toThrow(/bounded regular file/)
    expect(await readFile(target,'utf8')).toBe('{"version":3,"bindings":[]}')
  })

  it('waits for an external binding lock before reading', async () => {
    const {file,bindings}=await store()
    await mkdir(join(file,'..'),{recursive:true})
    await mkdir(`${file}.lock`)
    let settled=false
    const pending=bindings.get('project-a','mission-a').then(value=>{settled=true;return value})
    await new Promise(done=>setTimeout(done,75))
    expect(settled).toBe(false)
    await rmdir(`${file}.lock`)
    await expect(pending).resolves.toBeUndefined()
  })

  it('preserves concurrent bindings from separate instances', async () => {
    const {file,bindings} = await store()
    const second = new Dz23AcpMissionBindings(file)
    const profiles = {executor_profile_id:`parallax-acp-${'a'.repeat(32)}`, reviewer_profile_id:`parallax-acp-${'b'.repeat(32)}`}
    await Promise.all([
      bindings.add({project_id:'project-a',mission_id:'mission-a',...profiles}),
      second.add({project_id:'project-a',mission_id:'mission-b',...profiles}),
    ])
    await expect(bindings.get('project-a','mission-a')).resolves.toMatchObject({mission_id:'mission-a'})
    await expect(second.get('project-a','mission-b')).resolves.toMatchObject({mission_id:'mission-b'})
  })

  it('persists the adaptive metadata digest and rejects it for manual bindings',async()=>{
    const {file,bindings}=await store()
    const input={project_id:'project-a',mission_id:'mission-a',executor_profile_id:`parallax-acp-${'a'.repeat(32)}`,
      reviewer_profile_id:`parallax-acp-${'b'.repeat(32)}`,routing_decision_sha256:'c'.repeat(64),routing_metadata_sha256:'d'.repeat(64)}
    await expect(bindings.add({...input,routing_mode:'manual'})).rejects.toThrow('invalid')
    const saved=await bindings.add({...input,routing_mode:'adaptive'})
    await expect(new Dz23AcpMissionBindings(file).get('project-a','mission-a')).resolves.toEqual(saved)
    expect(saved.routing_metadata_sha256).toBe(input.routing_metadata_sha256)
  })

  it('persists only opaque profile IDs and restores a binding across store instances', async () => {
    const first = await store()
    const value = await first.bindings.add({ project_id: 'project-a', mission_id: 'mission-a',
      executor_profile_id: `parallax-acp-${'a'.repeat(32)}`, reviewer_profile_id: `parallax-acp-${'b'.repeat(32)}` })
    const second = new Dz23AcpMissionBindings(first.file)
    await expect(second.get('project-a', 'mission-a')).resolves.toEqual(value)
    await expect(readFile(first.file, 'utf8')).resolves.not.toMatch(/command|args|env|token|secret|workspace/i)
    await expect(second.referencesProfile(value.executor_profile_id)).resolves.toBe(true)
  })

  it('persists the adaptive route fingerprint with the exact selected executor and reviewer', async()=>{
    const first=await store()
    const value=await first.bindings.add({project_id:'project-a',mission_id:'mission-adaptive',
      executor_profile_id:`parallax-acp-${'a'.repeat(32)}`,reviewer_profile_id:`parallax-acp-${'b'.repeat(32)}`,
      routing_mode:'adaptive',routing_decision_sha256:'c'.repeat(64)})
    const second=new Dz23AcpMissionBindings(first.file)
    await expect(second.get('project-a','mission-adaptive')).resolves.toEqual(value)
    await expect(readFile(first.file,'utf8')).resolves.toContain('routing_decision_sha256')
    await expect(second.add({project_id:'project-a',mission_id:'mission-other',
      executor_profile_id:`parallax-acp-${'d'.repeat(32)}`,reviewer_profile_id:`parallax-acp-${'e'.repeat(32)}`,
      routing_mode:'adaptive'})).rejects.toThrow('invalid')
  })

  it('persists one distinct adaptive escalation profile and treats it as a binding reference', async()=>{
    const first=await store()
    const value=await first.bindings.add({project_id:'project-a',mission_id:'mission-escalation',
      executor_profile_id:`parallax-acp-${'a'.repeat(32)}`,executor_escalation_profile_id:`parallax-acp-${'c'.repeat(32)}`,
      reviewer_profile_id:`parallax-acp-${'b'.repeat(32)}`,routing_mode:'adaptive',routing_decision_sha256:'d'.repeat(64)})
    const second=new Dz23AcpMissionBindings(first.file)
    await expect(second.get('project-a','mission-escalation')).resolves.toEqual(value)
    await expect(second.referencesProfile(value.executor_escalation_profile_id!)).resolves.toBe(true)
    await expect(readFile(first.file,'utf8')).resolves.toContain('executor_escalation_profile_id')
  })

  it('serializes concurrent additions and rejects duplicate project/mission keys', async () => {
    const { bindings } = await store()
    const input = { project_id: 'project-a', mission_id: 'mission-a', executor_profile_id: `parallax-acp-${'a'.repeat(32)}`,
      reviewer_profile_id: `parallax-acp-${'b'.repeat(32)}` }
    const results = await Promise.allSettled([bindings.add(input), bindings.add(input)])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  })

  it('removes a completed binding atomically and leaves no temporary file', async () => {
    const { root, bindings } = await store()
    const input = { project_id: 'project-a', mission_id: 'mission-a', executor_profile_id: `parallax-acp-${'a'.repeat(32)}`,
      reviewer_profile_id: `parallax-acp-${'b'.repeat(32)}` }
    await bindings.add(input)
    await expect(bindings.remove('project-a', 'mission-a')).resolves.toBe(true)
    await expect(bindings.referencesProfile(input.executor_profile_id)).resolves.toBe(false)
    await expect(readdir(join(root, 'state'))).resolves.toEqual(['bindings.json'])
  })

  it('fails closed and preserves a malformed store rather than overwriting it', async () => {
    const { file, bindings } = await store()
    const contents = '{broken'
    await import('node:fs/promises').then(fs => fs.mkdir(join(file, '..'), { recursive: true }))
    await writeFile(file, contents)
    await expect(bindings.add({ project_id: 'project-a', mission_id: 'mission-a', executor_profile_id: `parallax-acp-${'a'.repeat(32)}`,
      reviewer_profile_id: `parallax-acp-${'b'.repeat(32)}` })).rejects.toThrow('corrupt; preserved')
    await expect(readFile(file, 'utf8')).resolves.toBe(contents)
  })

  it('rejects profile payloads and identical executor/reviewer bindings', async () => {
    const { bindings } = await store()
    const id = `parallax-acp-${'a'.repeat(32)}`
    await expect(bindings.add({ project_id: 'project-a', mission_id: 'mission-a', executor_profile_id: id, reviewer_profile_id: id })).rejects.toThrow('invalid')
    await expect(bindings.add({ project_id: 'project-a', mission_id: 'mission-a', executor_profile_id: id,
      reviewer_profile_id: `parallax-acp-${'b'.repeat(32)}`, command: 'evil' } as never)).rejects.toThrow('invalid')
  })
})
