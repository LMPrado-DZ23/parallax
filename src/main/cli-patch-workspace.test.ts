import { execFile } from 'node:child_process'
import { link, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { readCliPatchBaseFiles, readCliPatchBaseSnapshot } from './cli-patch-workspace'

const git = promisify(execFile)

async function initRepo(root:string):Promise<void> {
  await git('git',['init','-q'],{cwd:root,windowsHide:true})
  await git('git',['config','user.name','Parallax Test'],{cwd:root,windowsHide:true})
  await git('git',['config','user.email','parallax-test@example.invalid'],{cwd:root,windowsHide:true})
  await writeFile(join(root,'tracked.txt'),'base\n','utf8')
  await git('git',['add','tracked.txt'],{cwd:root,windowsHide:true})
  await git('git',['commit','-qm','test base'],{cwd:root,windowsHide:true})
}

describe('readCliPatchBaseFiles', () => {
  it('does not execute repository clean filters while preparing a snapshot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-git-'))
    try {
      await initRepo(root)
      await writeFile(join(root, '.gitattributes'), 'tracked.txt filter=probe\n', 'utf8')
      await git('git', ['config', 'filter.probe.clean', 'node -e "process.exit(42)"'], {cwd: root})
      await git('git', ['config', 'filter.probe.required', 'true'], {cwd: root})
      const patch = '--- a/tracked.txt\n+++ b/tracked.txt\n@@ -1 +1 @@\n-base\n+proposed\n'
      expect((await readCliPatchBaseSnapshot(root, patch)).baseFiles.get('tracked.txt')).toBe('base\n')
    } finally { await rm(root, {recursive: true, force: true}) }
  }, 60_000)

  it('preserves the UTF-8 byte order mark when binding tracked content', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-git-'))
    try {
      await initRepo(root)
      await writeFile(join(root, 'tracked.txt'), '\uFEFFbase\n', 'utf8')
      await git('git', ['add', 'tracked.txt'], {cwd: root})
      await git('git', ['commit', '-qm', 'UTF-8 BOM base'], {cwd: root})
      const patch = '--- a/tracked.txt\n+++ b/tracked.txt\n@@ -1 +1 @@\n-base\n+proposed\n'
      expect((await readCliPatchBaseSnapshot(root, patch)).baseFiles.get('tracked.txt')).toBe('\uFEFFbase\n')
    } finally { await rm(root, {recursive: true, force: true}) }
  }, 60_000)

  it('rejects modified bytes hidden from Git status by assume-unchanged', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-git-'))
    try {
      await initRepo(root)
      await git('git', ['update-index', '--assume-unchanged', 'tracked.txt'], {cwd: root})
      await writeFile(join(root, 'tracked.txt'), 'hidden change\n', 'utf8')
      const status = await git('git', ['status', '--porcelain', '--', 'tracked.txt'], {cwd: root})
      expect(status.stdout.trim()).toBe('')
      const patch = '--- a/tracked.txt\n+++ b/tracked.txt\n@@ -1 +1 @@\n-base\n+proposed\n'
      await expect(readCliPatchBaseSnapshot(root, patch)).rejects.toThrow(/differ from the Git index/i)
    } finally { await rm(root, {recursive: true, force: true}) }
  }, 60_000)

  it('rejects ignored files as patch bases', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-git-'))
    try {
      await initRepo(root)
      await writeFile(join(root, '.gitignore'), 'ignored.txt\n')
      await writeFile(join(root, 'ignored.txt'), 'base\n')
      const patch = '--- a/ignored.txt\n+++ b/ignored.txt\n@@ -1 +1 @@\n-base\n+new\n'
      await expect(readCliPatchBaseSnapshot(root, patch)).rejects.toThrow()
    } finally { await rm(root, {recursive: true, force: true}) }
  }, 60_000)

  it('rejects hardlinked files even when their workspace path is regular', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-read-'))
    const outside = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-outside-'))
    try {
      await writeFile(join(outside, 'private.txt'), 'private\n')
      await link(join(outside, 'private.txt'), join(root, 'linked.txt'))
      const patch = '--- a/linked.txt\n+++ b/linked.txt\n@@ -1 +1 @@\n-private\n+changed\n'
      await expect(readCliPatchBaseFiles(root, patch)).rejects.toThrow()
    } finally {
      await rm(root, {recursive: true, force: true})
      await rm(outside, {recursive: true, force: true})
    }
  })

  it('reads only existing safe text targets and leaves create targets absent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-read-'))
    try {
      await mkdir(join(root, 'src'))
      await writeFile(join(root, 'src', 'a.ts'), 'const value = 1\n', 'utf8')
      const patch = '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-const value = 1\n+const value = 2\n--- /dev/null\n+++ b/src/new.ts\n@@ -0,0 +1 @@\n+export {}\n'
      const base = await readCliPatchBaseFiles(root, patch)
      expect([...base]).toEqual([['src/a.ts', 'const value = 1\n']])
      await expect(readFile(join(root, 'src', 'new.ts'), 'utf8')).rejects.toMatchObject({code: 'ENOENT'})
    } finally { await rm(root, {recursive: true, force: true}) }
  })

  it('rejects protected credential paths before reading', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-read-'))
    try {
      await writeFile(join(root, '.env'), 'SECRET=value\n', 'utf8')
      const patch = '--- a/.env\n+++ b/.env\n@@ -1 +1 @@\n-SECRET=value\n+SECRET=other\n'
      await expect(readCliPatchBaseFiles(root, patch)).rejects.toThrow(/protected/i)
    } finally { await rm(root, {recursive: true, force: true}) }
  })

  it('rejects missing base files and non-UTF8 files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-read-'))
    try {
      await expect(readCliPatchBaseFiles(root, '--- a/missing.txt\n+++ b/missing.txt\n@@ -1 +1 @@\n-old\n+new\n')).rejects.toThrow(/missing/i)
      await writeFile(join(root, 'binary.txt'), Buffer.from([0xff, 0xfe, 0xfd]))
      await expect(readCliPatchBaseFiles(root, '--- a/binary.txt\n+++ b/binary.txt\n@@ -1 +1 @@\n-old\n+new\n')).rejects.toThrow(/UTF-8/i)
    } finally { await rm(root, {recursive: true, force: true}) }
  })

  it('rejects a path that traverses a symbolic link', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-read-'))
    const outside = await mkdtemp(join(tmpdir(), 'parallax-cli-patch-outside-'))
    try {
      await writeFile(join(outside, 'note.txt'), 'outside\n', 'utf8')
      await symlink(outside, join(root, 'linked'), 'junction')
      const patch = '--- a/linked/note.txt\n+++ b/linked/note.txt\n@@ -1 +1 @@\n-outside\n+other\n'
      await expect(readCliPatchBaseFiles(root, patch)).rejects.toThrow(/symbolic links/i)
    } finally {
      await rm(root, {recursive: true, force: true})
      await rm(outside, {recursive: true, force: true})
    }
  })

  it('binds prepared base files to Git HEAD and refuses dirty affected targets', async () => {
    const root=await mkdtemp(join(tmpdir(),'parallax-cli-patch-git-'))
    try {
      await initRepo(root)
      const patch='--- a/tracked.txt\n+++ b/tracked.txt\n@@ -1 +1 @@\n-base\n+proposed\n'
      const snapshot=await readCliPatchBaseSnapshot(root,patch)
      expect(snapshot.head).toMatch(/^[a-f0-9]{40,64}$/i)
      expect(snapshot.baseFiles.get('tracked.txt')).toBe('base\n')
      await writeFile(join(root,'tracked.txt'),'local edit\n','utf8')
      await expect(readCliPatchBaseSnapshot(root,patch)).rejects.toThrow(/differ from the Git index/i)
    } finally { await rm(root,{recursive:true,force:true}) }
  }, 60_000)
})
