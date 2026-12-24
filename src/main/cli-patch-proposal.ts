import { createHash } from 'node:crypto'

export type CliPatchOperation = 'create' | 'update' | 'delete'
export interface CliStagedFileProposal {
  path: string
  operation: CliPatchOperation
  baseContent?: string
  proposedContent?: string
  baseSha256?: string
  proposedSha256?: string
}
export interface CliPatchProposal { files: CliStagedFileProposal[] }

const MAX_PATCH_BYTES = 2 * 1024 * 1024
const MAX_PROPOSED_FILE_BYTES = 1024 * 1024
const MAX_PROPOSED_TOTAL_BYTES = 8 * 1024 * 1024
const MAX_FILES = 128
const MAX_LINES = 100_000
const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')

function fail(message: string): never { throw new Error(`Invalid CLI patch: ${message}`) }
function validatePath(value: string): string {
  const hasControl = [...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  if (!value || value === '/dev/null' || /[\\\s:]/.test(value) || hasControl || value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.includes('"') || value.includes("'")) fail('unsupported or absolute path')
  const parts = value.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..' || part.endsWith('.')
      || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(part)
      || part.startsWith('"') || part.startsWith("'"))) fail('path traversal or ambiguous path')
  return value
}
function splitLines(value: string): string[] {
  if (value.includes('\0')) fail('unsupported content encoding or newline form')
  return value.match(/[^\n]*\n|[^\n]+$/g) ?? []
}
function stripLineEnding(line: string): string { return line.replace(/\r?\n$/, '') }
function hunkCounts(line: string): {oldCount: number; newCount: number} {
  const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(stripLineEnding(line))
  if (!hunk) fail('malformed hunk header')
  const oldCount = Number(hunk[2] ?? 1); const newCount = Number(hunk[4] ?? 1)
  if ((oldCount === 0 && newCount === 0) || oldCount > MAX_LINES || newCount > MAX_LINES) fail('invalid hunk range')
  return {oldCount, newCount}
}
function parseTargetPaths(lines: string[]): Array<{path: string; operation: CliPatchOperation}> {
  const targets: Array<{path: string; operation: CliPatchOperation}> = []
  const seen = new Set<string>()
  let i = 0
  while (i < lines.length) {
    let gitHeader: string[] | undefined
    if (lines[i]!.startsWith('diff --git ')) {
      const fields = stripLineEnding(lines[i++]!).split(' ')
      if (fields.length !== 4 || fields[0] !== 'diff' || fields[1] !== '--git') fail('ambiguous git diff header')
      gitHeader = [fields[2]!, fields[3]!]
      if (!gitHeader[0].startsWith('a/') || !gitHeader[1].startsWith('b/')) fail('unsupported git diff path prefixes')
      validatePath(gitHeader[0].slice(2)); validatePath(gitHeader[1].slice(2))
      if (i < lines.length && lines[i]!.startsWith('index ')) {
        if (!/^index [a-f0-9]{4,64}\.\.[a-f0-9]{4,64}(?: [0-7]{6})?(?:\r?\n)?$/.test(lines[i]!)) fail('invalid git index metadata')
        i++
      }
    }
    const oldHeader = stripLineEnding(lines[i++] ?? '')
    const newHeader = stripLineEnding(lines[i++] ?? '')
    if (!oldHeader.startsWith('--- ') || !newHeader.startsWith('+++ ') || newHeader.includes('\t')) fail('expected unquoted file headers')
    const oldRaw = oldHeader.slice(4); const newRaw = newHeader.slice(4)
    const creating = oldRaw === '/dev/null'; const deleting = newRaw === '/dev/null'
    if (creating && deleting) fail('empty file operation')
    const oldPath = creating ? undefined : validatePath(oldRaw.replace(/^a\//, ''))
    const newPath = deleting ? undefined : validatePath(newRaw.replace(/^b\//, ''))
    if (oldPath && newPath && oldPath !== newPath) fail('rename or mismatched paths are unsupported')
    if (gitHeader && ((oldPath && gitHeader[0] !== `a/${oldPath}`) || (newPath && gitHeader[1] !== `b/${newPath}`))) fail('git header paths do not match file headers')
    const path = oldPath ?? newPath!
    if (seen.has(path)) fail('duplicate path')
    seen.add(path)
    targets.push({path, operation: creating ? 'create' : deleting ? 'delete' : 'update'})
    let sawHunk = false
    while (i < lines.length && lines[i]!.startsWith('@@ ')) {
      sawHunk = true
      const {oldCount, newCount} = hunkCounts(lines[i++]!)
      let oldSeen = 0; let newSeen = 0
      while (oldSeen < oldCount || newSeen < newCount) {
        if (i >= lines.length) fail('truncated hunk')
        const body = lines[i++]!
        if (stripLineEnding(body) === '\\ No newline at end of file') fail('no-newline markers are unsupported')
        const prefix = body[0]
        if (prefix === ' ' || prefix === '-') { if (++oldSeen > oldCount) fail('hunk exceeds declared old line count') }
        else if (prefix !== '+') fail('malformed hunk line')
        if (prefix === ' ' || prefix === '+') { if (++newSeen > newCount) fail('hunk exceeds declared new line count') }
      }
    }
    if (!sawHunk) fail('file has no hunks')
    if (i < lines.length && !lines[i]!.startsWith('--- ') && !lines[i]!.startsWith('diff --git ')) fail('unsupported metadata or malformed patch')
    if (targets.length > MAX_FILES) fail('too many files')
  }
  if (!targets.length) fail('empty patch')
  return targets
}

/** Lists safe target paths and operations before exact base contents are loaded by a trusted caller. */
export function listCliUnifiedDiffTargets(diff: string): Array<{path: string; operation: CliPatchOperation}> {
  if (Buffer.byteLength(diff, 'utf8') > MAX_PATCH_BYTES) fail('patch exceeds size limit')
  if (diff.includes('\0')) fail('unsupported patch newline or binary content')
  const lines = splitLines(diff)
  if (lines.length > MAX_LINES) fail('patch exceeds line limit')
  return parseTargetPaths(lines)
}

/** Parses a deliberately strict unified-diff subset against exact caller-supplied base text. */
export function parseCliUnifiedDiff(diff: string, baseFiles: ReadonlyMap<string, string>): CliPatchProposal {
  if (Buffer.byteLength(diff, 'utf8') > MAX_PATCH_BYTES) fail('patch exceeds size limit')
  if (diff.includes('\0')) fail('unsupported patch newline or binary content')
  const lines = splitLines(diff)
  if (lines.length > MAX_LINES) fail('patch exceeds line limit')
  const targets = parseTargetPaths(lines)
  const result: CliStagedFileProposal[] = []
  let proposedBytes = 0
  const seen = new Set<string>()
  let i = 0
  while (i < lines.length) {
    let gitHeader: string[] | undefined
    if (lines[i]!.startsWith('diff --git ')) {
      const fields = stripLineEnding(lines[i++]!).split(' ')
      if (fields.length !== 4 || fields[0] !== 'diff' || fields[1] !== '--git') fail('ambiguous git diff header')
      gitHeader = [fields[2]!, fields[3]!]
      if (!gitHeader[0].startsWith('a/') || !gitHeader[1].startsWith('b/')) fail('unsupported git diff path prefixes')
      validatePath(gitHeader[0].slice(2)); validatePath(gitHeader[1].slice(2))
      if (i < lines.length && lines[i]!.startsWith('index ')) {
        if (!/^index [a-f0-9]{4,64}\.\.[a-f0-9]{4,64}(?: [0-7]{6})?(?:\r?\n)?$/.test(lines[i]!)) fail('invalid git index metadata')
        i++
      }
    }
    const header = stripLineEnding(lines[i++] ?? '')
    if (header !== '--- ' + header.slice(4) || !header.startsWith('--- ')) fail('expected unquoted --- header')
    const oldPathRaw = header.slice(4)
    const next = stripLineEnding(lines[i++] ?? '')
    if (!next.startsWith('+++ ') || next.includes('\t')) fail('expected unquoted +++ header')
    const newPathRaw = next.slice(4)
    const creating = oldPathRaw === '/dev/null'
    const deleting = newPathRaw === '/dev/null'
    if (creating && deleting) fail('empty file operation')
    const oldPath = creating ? undefined : validatePath(oldPathRaw.replace(/^a\//, ''))
    const newPath = deleting ? undefined : validatePath(newPathRaw.replace(/^b\//, ''))
    if (oldPath && newPath && oldPath !== newPath) fail('rename or mismatched paths are unsupported')
    if (gitHeader && ((oldPath && gitHeader[0] !== `a/${oldPath}`) || (newPath && gitHeader[1] !== `b/${newPath}`))) fail('git header paths do not match file headers')
    const path = oldPath ?? newPath!
    if (seen.has(path)) fail('duplicate path')
    seen.add(path)
    if (result.length >= MAX_FILES) fail('too many files')
    const base = baseFiles.get(path)
    if (!creating && base === undefined) fail('missing base content')
    if (creating && base !== undefined) fail('create target already exists')
    const original = base === undefined ? [] : splitLines(base)
    const output: string[] = []
    let source = 0
    let sawHunk = false
    while (i < lines.length && lines[i]!.startsWith('@@ ')) {
      sawHunk = true
      const hunkLine = lines[i++]!
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(stripLineEnding(hunkLine))
      if (!hunk) fail('malformed hunk header')
      const {oldCount, newCount} = hunkCounts(hunkLine)
      const oldStart = Number(hunk[1]); const newStart = Number(hunk[3])
      if (oldStart < 0 || newStart < 0 || (oldCount === 0 && newCount === 0) || oldCount > MAX_LINES || newCount > MAX_LINES) fail('invalid hunk range')
      const target = oldCount === 0 ? oldStart : oldStart - 1
      if (target < source || target > original.length || newStart !== output.length + (target - source) + (newCount ? 1 : 0)) fail('hunk position mismatch')
      output.push(...original.slice(source, target)); source = target
      let oldSeen = 0; let newSeen = 0
      while (oldSeen < oldCount || newSeen < newCount) {
        if (i >= lines.length) fail('truncated hunk')
        const line = lines[i++]!
        if (stripLineEnding(line) === '\\ No newline at end of file') fail('no-newline markers are unsupported')
        const prefix = line[0]; const body = line.slice(1)
        if (![' ', '+', '-'].includes(prefix ?? '')) fail('malformed hunk line')
        if (prefix !== '+') { if (oldSeen >= oldCount || original[source] !== body) fail('stale or mismatched base context'); source++; oldSeen++ }
        if (prefix !== '-') { if (newSeen >= newCount) fail('hunk exceeds declared new line count'); output.push(body); newSeen++ }
      }
      if (oldSeen !== oldCount || newSeen !== newCount) fail('truncated or inconsistent hunk')
    }
    if (!sawHunk) fail('file has no hunks')
    output.push(...original.slice(source))
    if (deleting && (source !== original.length || output.length !== 0)) fail('delete patch must remove the complete file')
    if (!deleting && !creating && output.join('') === base) fail('patch does not change file content')
    if (i < lines.length && !lines[i]!.startsWith('--- ') && !lines[i]!.startsWith('diff --git ')) fail('unsupported metadata or malformed patch')
    const proposed = deleting ? undefined : output.join('')
    if (proposed !== undefined) {
      const bytes = Buffer.byteLength(proposed, 'utf8')
      proposedBytes += bytes
      if (bytes > MAX_PROPOSED_FILE_BYTES || proposedBytes > MAX_PROPOSED_TOTAL_BYTES) fail('proposed content exceeds size limit')
    }
    result.push({ path, operation: creating ? 'create' : deleting ? 'delete' : 'update', ...(base !== undefined ? { baseContent: base, baseSha256: hash(base) } : {}), ...(proposed !== undefined ? { proposedContent: proposed, proposedSha256: hash(proposed) } : {}) })
  }
  if (!result.length) fail('empty patch')
  if (result.length !== targets.length || result.some((file, index) => file.path !== targets[index]?.path || file.operation !== targets[index]?.operation)) fail('target path and patch body disagree')
  return { files: result }
}
