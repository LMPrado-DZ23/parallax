import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inspectDz23Project, parseGitStatus } from './dz23-project-inspector'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })))
})

async function project() {
  const root = await mkdtemp(join(tmpdir(), 'parallax-project-inspector-'))
  roots.push(root)
  return root
}

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', `core.hooksPath=${resolve(cwd, '..', 'empty-hooks')}`, ...args], { cwd, stdio: 'ignore', windowsHide: true })
}

describe('DZ23 local project inspection', () => {
  it('returns the selected root and bounded Git branch, revision, and change counts without filenames', async () => {
    const root = await project()
    git(root, 'init', '--quiet', '--template=', '--initial-branch=main')
    await writeFile(join(root, 'tracked.txt'), 'base\n')
    await writeFile(join(root, 'staged.txt'), 'base\n')
    git(root, 'add', '--', 'tracked.txt', 'staged.txt')
    git(root, '-c', 'user.name=Parallax Test', '-c', 'user.email=parallax@example.invalid', 'commit', '--quiet', '-m', 'baseline')
    await writeFile(join(root, 'tracked.txt'), 'changed\n')
    await writeFile(join(root, 'staged.txt'), 'staged change\n')
    git(root, 'add', '--', 'staged.txt')
    await writeFile(join(root, 'untracked.txt'), 'new\n')

    const result = await inspectDz23Project({project_id: 'project-test', name: 'Test', path: root})
    expect(result).toMatchObject({
      project_id: 'project-test',
      name: 'Test',
      root,
      repository: {status: 'git', root, branch: 'main', staged: 1, unstaged: 1, untracked: 1, conflicted: 0, changed: 3},
    })
    expect(result.repository.status === 'git' ? result.repository.head : null).toMatch(/^[a-f0-9]{40,64}$/i)
    expect(JSON.stringify(result)).not.toContain('tracked.txt')
    expect(JSON.stringify(result)).not.toContain('untracked.txt')
  }, 120_000)

  it('reports non-repository folders without returning Git diagnostic text', async () => {
    const root = await project()
    await mkdir(join(root, 'empty'))
    const result = await inspectDz23Project({project_id: 'project-test', name: 'Empty', path: join(root, 'empty')})
    expect(result.repository).toEqual({status: 'not_git'})
    expect(JSON.stringify(result)).not.toMatch(/fatal:|not a git repository/i)
  }, 120_000)

  it('resolves the repository root when the registered project is a nested directory', async () => {
    const root = await project()
    git(root, 'init', '--quiet', '--template=', '--initial-branch=main')
    const nested = join(root, 'nested', 'workspace')
    await mkdir(nested, {recursive: true})
    const result = await inspectDz23Project({project_id: 'project-test', name: 'Nested', path: nested})
    expect(result.root).toBe(nested)
    expect(result.repository).toMatchObject({status: 'git', root, branch: 'main', changed: 0})
  }, 120_000)

  it('parses NUL-delimited porcelain records with newlines in file names and skips rename source paths', () => {
    const sha = 'a'.repeat(40)
    const output = `# branch.oid ${sha}\0# branch.head main\0? untracked\nname.txt\0` +
      `2 R. N... 100644 100644 100644 ${sha} ${sha} R100 renamed.txt\0old\nname.txt\0`
    expect(parseGitStatus(output)).toEqual({branch: 'main', head: sha, staged: 1, unstaged: 0, untracked: 1, conflicted: 0, changed: 2})
  })

  it('counts changes only within a registered nested workspace', async () => {
    const root = await project()
    git(root, 'init', '--quiet', '--template=', '--initial-branch=main')
    const nested = join(root, 'workspace')
    await mkdir(nested)
    await writeFile(join(root, 'outside.txt'), 'outside')
    await writeFile(join(nested, 'inside.txt'), 'inside')
    const result = await inspectDz23Project({project_id:'project-test',name:'Nested',path:nested})
    expect(result.repository).toMatchObject({status:'git',root,untracked:1,changed:1})
    expect(JSON.stringify(result)).not.toContain('outside.txt')
  }, 120_000)

  it('rejects untrusted or non-canonical project paths before invoking Git', async () => {
    await expect(inspectDz23Project({project_id: 'project-test', name: 'bad', path: 'relative'})).rejects.toThrow('canonical registered project')
  })
})
