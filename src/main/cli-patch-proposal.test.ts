import { describe, expect, it } from 'vitest'
import { listCliUnifiedDiffTargets, parseCliUnifiedDiff } from './cli-patch-proposal'

describe('parseCliUnifiedDiff', () => {
  it('rejects expanded content above the per-file limit', () => {
    const base = 'x'.repeat(1024 * 1024) + '\nold\n'
    const patch = '--- a/x\n+++ b/x\n@@ -2 +2 @@\n-old\n+new\n'
    expect(() => parseCliUnifiedDiff(patch, new Map([['x', base]]))).toThrow(/proposed content exceeds size limit/)
  })
  it('parses valid multi-file changes and preserves exact newlines', () => {
    const diff = 'diff --git a/a.txt b/a.txt\nindex 1a2b3c4..5d6e7f8 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\ndiff --git a/new.txt b/new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1 @@\n+created\n'
    // Mode metadata is intentionally unsupported; plain unified headers are the accepted subset here.
    const plainDiff = diff.slice(diff.indexOf('--- a/a.txt')).replace('diff --git a/new.txt b/new.txt\nnew file mode 100644\n', '')
    const got = parseCliUnifiedDiff(plainDiff, new Map([['a.txt', 'one\ntwo\n']]))
    expect(got.files.map((f) => f.operation)).toEqual(['update', 'create'])
    expect(got.files[0]?.proposedContent).toBe('one\nTWO\n')
    expect(got.files[1]?.proposedContent).toBe('created\n')
  })
  it('supports deletion', () => {
    expect(parseCliUnifiedDiff('--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n', new Map([['x', 'gone\n']])).files[0]?.operation).toBe('delete')
  })
  it('rejects inconsistent git headers for create and delete operations', () => {
    const create = 'diff --git a/other b/x\n--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+new\n'
    const remove = 'diff --git a/x b/other\n--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n'
    for (const patch of [create, remove]) {
      expect(() => listCliUnifiedDiffTargets(patch)).toThrow(/git header paths/)
      expect(() => parseCliUnifiedDiff(patch, new Map([['x', 'old\n']]))).toThrow(/git header paths/)
    }
    expect(listCliUnifiedDiffTargets(create.replace('a/other', 'a/x'))).toEqual([{path:'x',operation:'create'}])
    expect(listCliUnifiedDiffTargets(remove.replace('b/other', 'b/x'))).toEqual([{path:'x',operation:'delete'}])
  })
  it('accepts ordinary git headers and CRLF file content while checking exact base text', () => {
    const patch = 'diff --git a/x b/x\nindex 1111111..2222222 100644\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n first\r\n--- marker\r\n+--- changed\r\n'
    expect(parseCliUnifiedDiff(patch, new Map([['x', 'first\r\n-- marker\r\n']])).files[0]?.proposedContent).toBe('first\r\n--- changed\r\n')
  })
  it('rejects a deletion that leaves original content behind', () => {
    expect(() => parseCliUnifiedDiff('--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-remove\n', new Map([['x', 'remove\nkeep\n']]))).toThrow()
  })
  it('lists paths and operations before a trusted caller loads base contents', () => {
    expect(listCliUnifiedDiffTargets('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n--- /dev/null\n+++ b/y\n@@ -0,0 +1 @@\n+new\n'))
      .toEqual([{path: 'x', operation: 'update'}, {path: 'y', operation: 'create'}])
  })
  it('rejects stale context, traversal, malformed/truncated, duplicate, binary, mode, rename and quoted paths', () => {
    const rejects = (d: string, b = new Map<string, string>()) => expect(() => parseCliUnifiedDiff(d, b)).toThrow()
    rejects('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n', new Map([['a/x', 'other\n']]))
    rejects('--- ../x\n+++ ../x\n@@ -0,0 +1 @@\n+x\n')
    rejects('--- a/x:stream\n+++ b/x:stream\n@@ -0,0 +1 @@\n+x\n')
    rejects('--- a/CON.txt\n+++ b/CON.txt\n@@ -0,0 +1 @@\n+x\n')
    rejects('--- a/name.\n+++ b/name.\n@@ -0,0 +1 @@\n+x\n')
    rejects('--- a/x\n+++ b/x\n@@ -1,2 +1,1 @@\n-x\n')
    rejects('--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+x\n--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+y\n')
    rejects('GIT binary patch\n')
    rejects('diff --git a/x b/x\nold mode 100644\n')
    rejects('--- a/x\n+++ b/y\n@@ -1 +1 @@\n-x\n+y\n', new Map([['a/x', 'x\n']]))
    rejects('--- "a/x"\n+++ "a/x"\n@@ -0,0 +1 @@\n+x\n')
  })
  it('does not mutate caller input', () => {
    const base = new Map([['x', 'old\n']]); const before = [...base]
    parseCliUnifiedDiff('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n', base)
    expect([...base]).toEqual(before)
  })
})
