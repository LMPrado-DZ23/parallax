import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { dz23ProjectStateDir } from './dz23-mcp'
import { Dz23ProjectRegistry } from './dz23-project-registry'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'parallax-project-registry-'))
  return { root, file: join(root, 'registry.json'), close: () => rm(root, { recursive: true, force: true }) }
}

describe('DZ23 local project registry', () => {
  it('preserves oversized registry files without attempting to replace them', async () => {
    const temp = await fixture()
    const content = ' '.repeat(2 * 1024 * 1024 + 1)
    try {
      await writeFile(temp.file, content)
      await expect(new Dz23ProjectRegistry(temp.file).list()).rejects.toThrow(/bounded regular file/)
      expect(await readFile(temp.file, 'utf8')).toBe(content)
    } finally { await temp.close() }
  })

  it.skipIf(process.platform === 'win32')('rejects a symlinked registry without reading its target', async () => {
    const temp = await fixture()
    try {
      const target = join(temp.root, 'other.json')
      await writeFile(target, '{"version":1,"projects":[]}')
      await symlink(target, temp.file)
      await expect(new Dz23ProjectRegistry(temp.file).list()).rejects.toThrow(/bounded regular file/)
      expect(await readFile(target, 'utf8')).toBe('{"version":1,"projects":[]}')
    } finally { await temp.close() }
  })

  it('preserves registrations made by separate registry instances concurrently', async () => {
    const temp = await fixture()
    const projects = Array.from({length: 8}, (_, index) => join(temp.root, `Project ${index}`))
    try {
      await Promise.all(projects.map(path => mkdir(path)))
      const registered = await Promise.all(projects.map(path => new Dz23ProjectRegistry(temp.file).register(path)))
      const persisted = await new Dz23ProjectRegistry(temp.file).list()
      expect(persisted.map(item => item.project_id).sort()).toEqual(registered.map(item => item.project_id).sort())
    } finally { await temp.close() }
  }, 120_000)

  it('continues resolving a valid legacy path-based ID without moving its existing state key', async () => {
    const temp = await fixture()
    const projectRoot = join(temp.root, 'Legacy Project')
    await mkdir(projectRoot)
    try {
      const canonicalPath = await realpath(projectRoot)
      const info = await stat(canonicalPath, {bigint: true})
      const normalizedPath = process.platform === 'win32' ? canonicalPath.toLocaleLowerCase('en-US') : canonicalPath
      const digest = createHash('sha256').update(normalizedPath, 'utf8').digest('hex')
      const legacyProjectId = `parallax-${digest.slice(0, 32)}`
      await writeFile(temp.file, JSON.stringify({version: 1, projects: [{project_id: legacyProjectId, name: 'Legacy Project',
        canonical_path: canonicalPath, device: String(info.dev), inode: String(info.ino)}]}), 'utf8')

      const registry = new Dz23ProjectRegistry(temp.file)
      expect(await registry.resolve(legacyProjectId)).toMatchObject({project_id: legacyProjectId, path: canonicalPath})
      expect(await registry.register(projectRoot)).toMatchObject({project_id: legacyProjectId, available: true})
      expect(JSON.parse(await readFile(temp.file, 'utf8')).projects).toHaveLength(1)
    } finally {
      await temp.close()
    }
  })

  it('registers a canonical owner-selected directory and resolves it without exposing paths in list results', async () => {
    const temp = await fixture()
    const projectRoot = join(temp.root, 'My Project')
    await mkdir(projectRoot)
    try {
      const registry = new Dz23ProjectRegistry(temp.file)
      const added = await registry.register(projectRoot)
      expect(added).toMatchObject({name: 'My Project', available: true})
      expect(added.project_id).toMatch(/^parallax-[a-f0-9]{32}$/)
      expect(await registry.list()).toEqual([added])
      expect(JSON.stringify(await registry.list())).not.toContain(projectRoot)
      expect(await registry.resolve(added.project_id)).toEqual({project_id: added.project_id, name: 'My Project', path: projectRoot})
      expect(JSON.parse(await readFile(temp.file, 'utf8'))).toMatchObject({version: 1, projects: [{project_id: added.project_id, name: 'My Project'}]})

      const restarted = new Dz23ProjectRegistry(temp.file)
      expect(await restarted.resolve(added.project_id)).toEqual({project_id: added.project_id, name: 'My Project', path: projectRoot})
    } finally {
      await temp.close()
    }
  })

  it('deduplicates canonical paths and serializes concurrent registrations', async () => {
    const temp = await fixture()
    const projectA = join(temp.root, 'A')
    const projectB = join(temp.root, 'B')
    await Promise.all([mkdir(projectA), mkdir(projectB)])
    try {
      const registry = new Dz23ProjectRegistry(temp.file)
      const [a1, a2, b] = await Promise.all([
        registry.register(projectA),
        registry.register(join(projectA, '.')),
        registry.register(projectB),
      ])
      expect(a1.project_id).toBe(a2.project_id)
      expect(b.project_id).not.toBe(a1.project_id)
      expect((await registry.list()).map((project) => project.project_id).sort()).toEqual([a1.project_id, b.project_id].sort())
    } finally {
      await temp.close()
    }
  })

  it('rejects missing paths, files, filesystem roots and invalid registry locations', async () => {
    const temp = await fixture()
    const file = join(temp.root, 'not-a-directory.txt')
    await writeFile(file, 'x')
    try {
      const registry = new Dz23ProjectRegistry(temp.file)
      await expect(registry.register(join(temp.root, 'missing'))).rejects.toMatchObject({code: 'ENOENT'})
      await expect(registry.register(file)).rejects.toThrow('must be a directory')
      await expect(registry.register(parse(temp.root).root)).rejects.toThrow('filesystem root')
      expect(() => new Dz23ProjectRegistry('relative/registry.json')).toThrow('absolute non-root')
      await expect(registry.resolve('project-a')).rejects.toThrow('project_id is invalid')
    } finally {
      await temp.close()
    }
  })

  it('fails closed on corrupt or unsupported registry contents without replacing them', async () => {
    const temp = await fixture()
    const original = '{bad json'
    await writeFile(temp.file, original)
    try {
      const registry = new Dz23ProjectRegistry(temp.file)
      await expect(registry.list()).rejects.toThrow('corrupt')
      await expect(registry.register(temp.root)).rejects.toThrow('corrupt')
      expect(await readFile(temp.file, 'utf8')).toBe(original)
    } finally {
      await temp.close()
    }
  })

  it('keeps replaced directory identity unavailable and assigns the replacement a separate project profile', async () => {
    const temp = await fixture()
    const projectRoot = join(temp.root, 'Project')
    const archivedRoot = join(temp.root, 'Project-old')
    await mkdir(projectRoot)
    try {
      const registry = new Dz23ProjectRegistry(temp.file)
      const registered = await registry.register(projectRoot)
      const oldStateDir = dz23ProjectStateDir(join(temp.root, 'runtime'), registered.project_id)
      await mkdir(oldStateDir, {recursive: true})
      await writeFile(join(oldStateDir, 'preserved-state.json'), '{"retained":true}', 'utf8')
      await rename(projectRoot, archivedRoot)
      await mkdir(projectRoot)
      const [status] = await registry.list()
      expect(status).toMatchObject({project_id: registered.project_id, available: false, reason: 'directory_changed'})
      await expect(registry.resolve(registered.project_id)).rejects.toThrow('choose it again to re-verify')
      const verified = await registry.register(projectRoot)
      expect(verified.available).toBe(true)
      expect(verified.project_id).not.toBe(registered.project_id)
      const replacementStateDir = dz23ProjectStateDir(join(temp.root, 'runtime'), verified.project_id)
      expect(replacementStateDir).not.toBe(oldStateDir)
      expect(await readFile(join(oldStateDir, 'preserved-state.json'), 'utf8')).toBe('{"retained":true}')
      await expect(registry.resolve(registered.project_id)).rejects.toThrow('choose it again to re-verify')
      expect(await registry.resolve(verified.project_id)).toMatchObject({path: projectRoot})
      expect(await registry.list()).toEqual([
        expect.objectContaining({project_id: registered.project_id, available: false, reason: 'directory_changed'}),
        verified,
      ])
      expect(await readFile(temp.file, 'utf8')).not.toContain(archivedRoot)
    } finally {
      await temp.close()
    }
  })
})
