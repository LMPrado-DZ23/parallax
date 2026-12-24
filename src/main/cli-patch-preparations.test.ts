import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CliPatchPreparations } from './cli-patch-preparations'

const input = {projectId:'project-a',workspacePath:'C:/workspace',missionId:'cli-patch-12345678',patchSha256:'a'.repeat(64),head:'b'.repeat(40)}

describe('CliPatchPreparations', () => {
  it('preserves an active approval reservation when the same patch is prepared again', () => {
    const preparations = new CliPatchPreparations(() => 1000)
    const record = preparations.remember(input)
    const token = preparations.reserve(record)!
    expect(preparations.consume(input)).toBe(false)
    expect(() => preparations.remember(input)).toThrow(/being approved/)
    expect(preparations.consumeReserved(record, token)).toBe(true)
    expect(preparations.get(input)).toBeUndefined()
  })

  it('binds exact project, workspace, mission, patch digest and base HEAD until one-use consumption', () => {
    const preparations = new CliPatchPreparations(() => 1000)
    const stored = preparations.remember(input)
    expect(stored.expiresAt).toBe(601_000)
    expect(preparations.get(input)).toEqual(stored)
    expect(preparations.get({...input,patchSha256:'c'.repeat(64)})).toBeUndefined()
    expect(preparations.consume(input)).toBe(true)
    expect(preparations.get(input)).toBeUndefined()
    expect(preparations.consume(input)).toBe(false)
  })

  it('verifies the exact diff bytes and all desktop preparation bindings', () => {
    const patch='--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-before\n+after\n'
    const patchSha256=createHash('sha256').update(patch,'utf8').digest('hex')
    const preparation={...input,missionId:'cli-patch-abcdefgh',patchSha256}
    const preparations=new CliPatchPreparations(()=>1000)
    const stored=preparations.remember(preparation)
    expect(preparations.verify({...preparation,patch})).toEqual(stored)
    expect(preparations.verify({...preparation,patch:patch+'#changed'})).toBeUndefined()
    expect(preparations.verify({...preparation,workspacePath:'C:/different',patch})).toBeUndefined()
    expect(preparations.verify({...preparation,missionId:'cli-patch-87654321',patch})).toBeUndefined()
  })

  it('expires stale preparations without making them reusable', () => {
    let now = 1000
    const preparations = new CliPatchPreparations(() => now)
    preparations.remember(input)
    now = 601_000
    expect(preparations.get(input)).toBeUndefined()
    expect(preparations.consume(input)).toBe(false)
  })
})
