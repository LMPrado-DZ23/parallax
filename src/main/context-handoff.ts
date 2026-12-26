import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {lstat, open, realpath} from 'node:fs/promises'
import {constants as fsConstants} from 'node:fs'
import {homedir} from 'node:os'
import {isAbsolute, relative, resolve, sep} from 'node:path'
import {promisify} from 'node:util'
import {createTwoFilesPatch} from 'diff'
import {redactSecrets} from '../shared/redact'
import type {Dz23ContextHandoffExportReceipt} from '../shared/bridge'

export const CONTEXT_HANDOFF_SCHEMA = 'ai_bridge.handoff/v1'
export const CONTEXT_ONLY_HANDOFF_SCHEMA = 'ai_bridge.handoff/v2'
export const HANDOFF_CONTEXT_ONLY = 'HANDOFF_CONTEXT_ONLY'
export const CONTEXT_HANDOFF_MAX_BYTES = 256 * 1024
export const CONTEXT_HANDOFF_MAX_DIFF_BYTES = 128 * 1024
export const CONTEXT_HANDOFF_MAX_ITEMS = 100
const MAX_SELECTED_FILE_BYTES = 1024 * 1024
const MAX_SELECTED_TOTAL_BYTES = 2 * 1024 * 1024
// Git startup can exceed five seconds on a busy Windows host. Keep both
// individual subprocesses and the complete operation bounded.
const GIT_TIMEOUT_MS = 20_000
const WORKSPACE_DIFF_DEADLINE_MS = 90_000
const execFileAsync = promisify(execFile)
const PROTECTED_SEGMENT = /^(?:\.env(?:\..*)?|.*\.env|\.(?:npmrc|yarnrc(?:\.yml)?|pypirc|netrc|git-credentials|htpasswd|pgpass|claude\.json|git|ssh|gnupg|aws|azure|kube|docker)|_netrc|id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|tfstate|ppk)|[^.]*(?:secret|passw(?:or)?d|credential|private[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|service[_-]?account|keyfile)[^.]*(?:\.(?:json|ya?ml|txt|toml|ini|conf|cfg|env|properties|xml|csv))?)$/i

export type PortableContextHandoff = {
  schema: typeof CONTEXT_HANDOFF_SCHEMA | typeof CONTEXT_ONLY_HANDOFF_SCHEMA
  handoff_mode?: typeof HANDOFF_CONTEXT_ONLY
  objective: string
  base_sha: string
  allowed_files: string[]
  decisions: string[]
  pending: string[]
  references: string[]
  tests: string[]
  diff: string
  diff_truncated: boolean
  created_at: string
  destination: string
  sha256: string
}

export type PortableContextHandoffInput = {
  objective: string
  baseSha: string
  handoffMode?: typeof HANDOFF_CONTEXT_ONLY
  allowedFiles?: string[]
  decisions?: string[]
  pending?: string[]
  references?: string[]
  tests?: string[]
  diff?: string
  createdAt?: string
}

export type PortableContextHandoffDraft = Omit<PortableContextHandoffInput, 'baseSha' | 'diff'>

function cleanText(value: string): string {
  const home = homedir()
  const redacted = redactSecrets(value)
  return home ? redacted.split(home).join('~') : redacted
}

function cleanList(values: string[] | undefined): string[] {
  if (values !== undefined && (!Array.isArray(values) || values.some(value => typeof value !== 'string'))) {
    throw new TypeError('portable context handoff list is invalid')
  }
  return (values ?? []).slice(0, CONTEXT_HANDOFF_MAX_ITEMS).map(cleanText)
}

function canonical(payload: Omit<PortableContextHandoff, 'sha256'> | PortableContextHandoff): string {
  const body = {...payload} as Record<string, unknown>
  delete body.sha256
  return JSON.stringify(body, Object.keys(body).sort())
}

function digest(payload: Omit<PortableContextHandoff, 'sha256'> | PortableContextHandoff): string {
  return createHash('sha256').update(canonical(payload), 'utf8').digest('hex')
}

function bytePrefix(value: string, limit: number): {text: string; truncated: boolean} {
  const bytes = Buffer.from(value, 'utf8')
  if (bytes.byteLength <= limit) return {text: value, truncated: false}
  let end = limit
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--
  return {text: bytes.subarray(0, end).toString('utf8'), truncated: true}
}

export function buildPortableContextHandoff(input: PortableContextHandoffInput, now = new Date()): PortableContextHandoff {
  if (!input || typeof input.objective !== 'string' || !input.objective.trim()) throw new TypeError('portable context objective is required')
  if (typeof input.baseSha !== 'string' || (input.baseSha !== '' && !/^[a-f0-9]{40,64}$/i.test(input.baseSha))) {
    throw new TypeError('portable context base SHA is invalid')
  }
  if (input.allowedFiles?.some(path => typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\')
      || path.split('/').some(part => !part || part === '.' || part === '..' || PROTECTED_SEGMENT.test(part)) || /^[A-Za-z]:/.test(path))) {
    throw new TypeError('portable context file paths must be safe relative paths')
  }
  const rawDiff = input.diff ?? ''
  if (typeof rawDiff !== 'string') throw new TypeError('portable context diff must be text')
  const diff = bytePrefix(cleanText(rawDiff), CONTEXT_HANDOFF_MAX_DIFF_BYTES)
  const createdAt = input.createdAt ?? now.toISOString()
  if (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) throw new TypeError('portable context timestamp is invalid')
  const body: Omit<PortableContextHandoff, 'sha256'> = {
    schema: input.handoffMode === HANDOFF_CONTEXT_ONLY ? CONTEXT_ONLY_HANDOFF_SCHEMA : CONTEXT_HANDOFF_SCHEMA,
    ...(input.handoffMode === HANDOFF_CONTEXT_ONLY ? {handoff_mode: HANDOFF_CONTEXT_ONLY} : {}),
    objective: cleanText(input.objective),
    base_sha: input.baseSha,
    allowed_files: cleanList(input.allowedFiles),
    decisions: cleanList(input.decisions),
    pending: cleanList(input.pending),
    references: cleanList(input.references),
    tests: cleanList(input.tests),
    diff: diff.text,
    diff_truncated: diff.truncated,
    created_at: createdAt,
    destination: '',
  }
  const payload = {...body, sha256: digest(body)}
  if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > CONTEXT_HANDOFF_MAX_BYTES) {
    throw new RangeError('portable context handoff exceeds the 256 KiB limit')
  }
  return payload
}

export function validatePortableContextHandoff(value: unknown): PortableContextHandoff {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('portable context handoff must be an object')
  const payload = value as Record<string, unknown>
  const isContextOnlyV2 = payload.schema === CONTEXT_ONLY_HANDOFF_SCHEMA
  const required = ['schema', ...(isContextOnlyV2 ? ['handoff_mode'] : []), 'objective','base_sha','allowed_files','decisions','pending','references','tests','diff','diff_truncated','created_at','destination','sha256']
  if (Object.keys(payload).length !== required.length || required.some(key => !(key in payload))) throw new TypeError('portable context handoff fields are invalid')
  if ((payload.schema !== CONTEXT_HANDOFF_SCHEMA && !isContextOnlyV2)
      || (isContextOnlyV2 && payload.handoff_mode !== HANDOFF_CONTEXT_ONLY)
      || typeof payload.objective !== 'string' || !payload.objective.trim()
      || typeof payload.base_sha !== 'string' || (payload.base_sha !== '' && !/^[a-f0-9]{40,64}$/i.test(payload.base_sha))
      || typeof payload.diff !== 'string' || typeof payload.diff_truncated !== 'boolean'
      || typeof payload.created_at !== 'string' || !Number.isFinite(Date.parse(payload.created_at))
      || typeof payload.destination !== 'string' || typeof payload.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(payload.sha256)
      || ['allowed_files','decisions','pending','references','tests'].some(key => !Array.isArray(payload[key])
        || (payload[key] as unknown[]).length > CONTEXT_HANDOFF_MAX_ITEMS || (payload[key] as unknown[]).some(item => typeof item !== 'string'))) {
    throw new TypeError('portable context handoff schema is invalid')
  }
  const typed = payload as unknown as PortableContextHandoff
  if (Buffer.byteLength(JSON.stringify(typed), 'utf8') > CONTEXT_HANDOFF_MAX_BYTES
      || Buffer.byteLength(typed.diff, 'utf8') > CONTEXT_HANDOFF_MAX_DIFF_BYTES) throw new RangeError('portable context handoff exceeds size limits')
  if (typed.allowed_files.some(path => !path || path.startsWith('/') || path.includes('\\')
      || path.split('/').some(part => !part || part === '.' || part === '..' || PROTECTED_SEGMENT.test(part)) || /^[A-Za-z]:/.test(path))) {
    throw new TypeError('portable context file paths are invalid')
  }
  if (digest(typed) !== typed.sha256) throw new TypeError('portable context handoff hash does not match')
  if (JSON.stringify(typed) !== JSON.stringify(JSON.parse(JSON.stringify(typed, (_key, item) => typeof item === 'string' ? cleanText(item) : item)))) {
    throw new TypeError('portable context handoff contains unredacted data')
  }
  return typed
}

export function setPortableHandoffDestination(
  value: PortableContextHandoff,
  destination: string,
  options: {consent: boolean; allowedDestinations: readonly string[]},
): PortableContextHandoff {
  const current = validatePortableContextHandoff(value)
  const target = cleanText(destination.trim())
  if (!target) throw new TypeError('portable context destination is required')
  if (options.consent !== true) throw new Error('explicit destination consent is required')
  if (!Array.isArray(options.allowedDestinations) || !options.allowedDestinations.includes(target)) {
    throw new Error('portable context destination is not allowed')
  }
  const body = {...current, destination: target}
  return {...body, sha256: digest(body)}
}

export function serializePortableContextHandoff(value: PortableContextHandoff): string {
  return JSON.stringify(validatePortableContextHandoff(value), null, 2)
}

/** Parse a bounded local file without applying its diff or forwarding its contents. */
export function inspectPortableContextHandoff(bytes: Uint8Array) {
  if (bytes.byteLength > CONTEXT_HANDOFF_MAX_BYTES) throw new RangeError('portable context handoff exceeds the 256 KiB limit')
  let value: unknown
  try { value = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)) }
  catch { throw new TypeError('portable context handoff is not valid UTF-8 JSON') }
  const payload = validatePortableContextHandoff(value)
  return {schema:payload.schema, sha256:payload.sha256, files:payload.allowed_files.length,
    diff_truncated:payload.diff_truncated, destination:payload.destination}
}

export function portableContextHandoffExportReceipt(input: {
  path: string
  payload: PortableContextHandoff
  files: number
  diffTruncated: boolean
}): Dz23ContextHandoffExportReceipt {
  const common = {status:'saved' as const,path:input.path,sha256:input.payload.sha256,files:input.files,diff_truncated:input.diffTruncated}
  return input.payload.schema === CONTEXT_ONLY_HANDOFF_SCHEMA
    ? {...common,schema:CONTEXT_ONLY_HANDOFF_SCHEMA,handoff_mode:HANDOFF_CONTEXT_ONLY}
    : {...common,schema:CONTEXT_HANDOFF_SCHEMA}
}

export function selectedWorkspaceFiles(workspaceRoot: string, selectedPaths: string[]): string[] {
  if (!isAbsolute(workspaceRoot) || resolve(workspaceRoot) !== workspaceRoot || !Array.isArray(selectedPaths)
      || selectedPaths.length === 0 || selectedPaths.length > CONTEXT_HANDOFF_MAX_ITEMS) {
    throw new TypeError('portable context file selection is invalid')
  }
  return [...new Set(selectedPaths.map(selectedPath => {
    if (typeof selectedPath !== 'string' || !isAbsolute(selectedPath)) throw new TypeError('selected context file must be an absolute path')
    const absolute = resolve(selectedPath)
    const rel = relative(workspaceRoot, absolute)
    if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`) || resolve(workspaceRoot, rel) !== absolute) {
      throw new Error('select files only inside the registered project folder')
    }
    return rel.split(sep).join('/')
  }))]
}

function safeRelativeFile(value: string): string {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.startsWith('/') || isAbsolute(value)
      || value.split('/').some(part => !part || part === '.' || part === '..' || PROTECTED_SEGMENT.test(part))) {
    throw new TypeError('portable context accepts only safe, relative, non-sensitive file paths')
  }
  return value
}

function inside(root: string, file: string): boolean {
  const child = relative(root, file)
  return child === '' || (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`))
}

function gitEnvironment(): NodeJS.ProcessEnv {
  const allow = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|OS)$/i
  return {...Object.fromEntries(Object.entries(process.env).filter(([key, value]) => allow.test(key) && value !== undefined)),
    GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0'}
}

async function runGit(root: string, args: string[], timeout = GIT_TIMEOUT_MS): Promise<Buffer> {
  const result = await execFileAsync('git', ['--no-pager','-c','core.fsmonitor=false','-c','core.pager=cat',
    '-c','diff.external=','--literal-pathspecs',...args], {
    cwd: root, env: gitEnvironment(), encoding: 'buffer', timeout,
    maxBuffer: MAX_SELECTED_TOTAL_BYTES + 1024 * 1024, windowsHide: true,
  })
  return Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout)
}

async function readSelectedFile(root: string, file: string): Promise<string> {
  const absolute = resolve(root, ...file.split('/'))
  if (!inside(root, absolute)) throw new TypeError('portable context file escapes its registered workspace')
  let current = root
  for (const part of file.split('/')) {
    current = resolve(current, part)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink()) throw new TypeError('portable context refuses symbolic links')
      if (current !== absolute && !info.isDirectory()) throw new TypeError('portable context path contains a non-directory segment')
      if (current === absolute && !info.isFile()) throw new TypeError('portable context accepts regular files only')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && current === absolute) return ''
      throw error
    }
  }
  const canonical = await realpath(absolute)
  if (!inside(root, canonical)) throw new TypeError('portable context file resolves outside its registered workspace')
  const handle = await open(canonical, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0))
  let bytes: Buffer
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1) throw new TypeError('portable context accepts regular files without hard links only')
    if (stat.size > MAX_SELECTED_FILE_BYTES) throw new RangeError('selected context file exceeds 1 MiB')
    // Bound allocation and reads even if the file grows after stat().
    const buffer = Buffer.alloc(MAX_SELECTED_FILE_BYTES + 1)
    let offset = 0
    while (offset < buffer.length) {
      const {bytesRead} = await handle.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset > MAX_SELECTED_FILE_BYTES) throw new RangeError('selected context file exceeds 1 MiB')
    bytes = buffer.subarray(0, offset)
  } finally { await handle.close() }
  try { return new TextDecoder('utf-8', {fatal:true}).decode(bytes) }
  catch { throw new TypeError('portable context selected file is not valid UTF-8 text') }
}

/** Build a handoff from only explicitly selected files inside a registered canonical workspace. */
export async function buildPortableContextHandoffFromWorkspace(
  workspaceRoot: string,
  draft: PortableContextHandoffDraft,
  now = new Date(),
): Promise<PortableContextHandoff> {
  if (typeof workspaceRoot !== 'string' || !isAbsolute(workspaceRoot) || resolve(workspaceRoot) !== workspaceRoot) {
    throw new TypeError('portable context requires a canonical registered workspace')
  }
  const root = await realpath(workspaceRoot)
  if (root !== workspaceRoot) throw new TypeError('portable context workspace identity changed')
  const requestedFiles = draft.allowedFiles ?? []
  if (!Array.isArray(requestedFiles) || requestedFiles.length > CONTEXT_HANDOFF_MAX_ITEMS) {
    throw new RangeError('portable context supports at most 100 selected files')
  }
  const files = [...new Set(requestedFiles.map(safeRelativeFile))]

  let baseSha = ''
  let gitAvailable = false
  const deadline = Date.now() + WORKSPACE_DIFF_DEADLINE_MS
  const remaining = () => {
    const value = deadline - Date.now()
    if (value <= 0) throw new RangeError('portable context diff exceeded its 90 second time limit')
    return Math.min(GIT_TIMEOUT_MS, value)
  }
  try {
    const output = (await runGit(root, ['rev-parse','--verify','HEAD'], remaining())).toString('utf8').trim()
    if (/^[a-f0-9]{40,64}$/i.test(output)) { baseSha = output; gitAvailable = true }
  } catch (error) {
    const failure = error as NodeJS.ErrnoException
    const exitCode = Number((error as {code?: unknown}).code)
    if (failure.code !== 'ENOENT' && exitCode !== 128 && exitCode !== 1) throw error
  }
  if (files.length && !gitAvailable) {
    throw new Error('portable context cannot verify the Git base for selected files')
  }
  if (files.length) {
    const top = (await runGit(root, ['rev-parse','--show-toplevel'], remaining())).toString('utf8').trim()
    if (!top || await realpath(top) !== root) throw new Error('portable context workspace must be the repository root')
  }

  const patches: string[] = []
  let selectedBytes = 0
  if (gitAvailable) {
    for (const file of files) {
      const current = await readSelectedFile(root, file)
      selectedBytes += Buffer.byteLength(current, 'utf8')
      if (selectedBytes > MAX_SELECTED_TOTAL_BYTES) throw new RangeError('selected context files exceed 2 MiB total')
      let baseBytes: Uint8Array = new Uint8Array()
      try {
        baseBytes = await runGit(root, ['show',`HEAD:${file}`], remaining())
      }
      catch (error) {
        const failure = error as NodeJS.ErrnoException & {stderr?: string | Buffer}
        const exitCode = Number((error as {code?: unknown}).code)
        const stderr = Buffer.isBuffer(failure.stderr) ? failure.stderr.toString('utf8') : String(failure.stderr ?? '')
        if (exitCode !== 128 || !/does not exist in ['"]HEAD['"]|exists on disk, but not in ['"]HEAD['"]/.test(stderr)) throw error
        // A path absent from HEAD is an untracked/new file; its base is empty.
      }
      selectedBytes += baseBytes.byteLength
      if (selectedBytes > MAX_SELECTED_TOTAL_BYTES) throw new RangeError('selected context files exceed 2 MiB total')
      let base: string
      try { base = new TextDecoder('utf-8', {fatal:true}).decode(baseBytes) }
      catch { throw new TypeError('portable context base file is not valid UTF-8 text') }
      const patch = createTwoFilesPatch(`a/${file}`, `b/${file}`, base, current, '', '', {context:3})
      if (base !== current) patches.push(patch)
    }
  }
  return buildPortableContextHandoff({...draft, baseSha, diff: patches.join('')}, now)
}
