import { lstat, open, realpath, stat } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { listCliUnifiedDiffTargets } from './cli-patch-proposal'

const MAX_FILE_BYTES = 1024 * 1024
const MAX_TOTAL_BYTES = 8 * 1024 * 1024
const PROTECTED_SEGMENT = /^(?:\.env(?:\..*)?|.*\.env|\.(?:npmrc|yarnrc(?:\.yml)?|pypirc|netrc|git-credentials|htpasswd|claude\.json|git|ssh|gnupg|aws|azure|kube|docker)|_netrc|id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|tfstate|ppk)|[^.]*(?:secret|passw(?:or)?d|credential|private[_-]?key|api[_-]?key|access[_-]?token|auth[_-]?token|service[_-]?account|keyfile)[^.]*(?:\.(?:json|ya?ml|txt|toml|ini|conf|cfg|env|properties|xml|csv))?)$/i
const execFileAsync = promisify(execFile)
const requireNative = createRequire(process.execPath)

interface NativeWorkspaceHandle {
  read(path: string, maxBytes: number): Buffer | Promise<Buffer>
  close(): void | Promise<void>
}

async function openPatchWorkspace(root: string): Promise<NativeWorkspaceHandle> {
  if (process.platform === 'linux') {
    // Linux procfs provides handle-relative paths. Keep each directory open and
    // reject symlinks at every component, including the final file.
    const directoryFlags = fsConstants.O_RDONLY | fsConstants.O_DIRECTORY | fsConstants.O_NOFOLLOW
    const rootHandle = await open(root, directoryFlags)
    try {
      const expected = await stat(root, {bigint: true})
      const actual = await rootHandle.stat({bigint: true})
      if (expected.dev !== actual.dev || expected.ino !== actual.ino) {
        throw new Error('CLI patch workspace identity changed.')
      }
    } catch (error) {
      await rootHandle.close()
      throw error
    }
    return {
      async read(path, maxBytes) {
        const directories = []
        try {
          const parts = validateProjectPath(path)
          let parent = rootHandle
          for (const part of parts.slice(0, -1)) {
            parent = await open(`/proc/self/fd/${parent.fd}/${part}`, directoryFlags)
            directories.push(parent)
          }
          const file = await open(`/proc/self/fd/${parent.fd}/${parts.at(-1)}`, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK)
          try {
            const info = await file.stat()
            if (!info.isFile() || info.nlink !== 1 || info.size > maxBytes) throw new Error('CLI patch file is linked, non-regular, or too large.')
            const buffer = Buffer.alloc(maxBytes + 1)
            let length = 0
            while (length < buffer.length) {
              const {bytesRead} = await file.read(buffer, length, buffer.length - length, length)
              if (!bytesRead) break
              length += bytesRead
            }
            if (length > maxBytes) throw new RangeError('CLI patch file exceeds the read limit.')
            return buffer.subarray(0, length)
          } finally { await file.close() }
        } finally { await Promise.all(directories.reverse().map(directory => directory.close())) }
      },
      close: () => rootHandle.close(),
    }
  }
  const target = `${process.platform}-${process.arch}`
  if (target !== 'win32-x64' && target !== 'linux-x64') throw new Error('Secure native workspace is unavailable on this platform.')
  const relativeAddon = ['integrations', 'agents-runtime', 'native', 'prebuilds', target, 'dz23_workspace_napi.node']
  const addonPath = process.resourcesPath
    ? join(process.resourcesPath, 'app.asar.unpacked', ...relativeAddon)
    : join(process.cwd(), ...relativeAddon)
  let addon: {workspaceAbiVersion(): number; WorkspaceRoot: new (root: string, device: string, inode: string) => NativeWorkspaceHandle}
  try {
    addon = requireNative(addonPath) as typeof addon
    if (addon.workspaceAbiVersion() !== 2 || typeof addon.WorkspaceRoot !== 'function') throw new Error('incompatible ABI')
  } catch {
    throw new Error('Secure native workspace is unavailable. Rebuild the Parallax native module.')
  }
  const identity = await stat(root, {bigint: true})
  return new addon.WorkspaceRoot(root, String(identity.dev), String(identity.ino))
}

function safeGitEnvironment(): NodeJS.ProcessEnv {
  const allowed = /^(?:PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|OS)$/i
  return {...Object.fromEntries(Object.entries(process.env).filter(([key, value]) => allowed.test(key) && value !== undefined)),
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(process.cwd(), `.parallax-no-config-${randomUUID()}`),GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}
}

async function runGit(root: string, args: string[]): Promise<string> {
  const result=await execFileAsync('git',['--no-pager','-c','core.fsmonitor=false','-c','core.pager=cat','--literal-pathspecs',...args],
    {cwd:root,env:safeGitEnvironment(),encoding:'utf8',timeout:10_000,maxBuffer:1024*1024,windowsHide:true})
  return result.stdout
}

function inside(root: string, file: string): boolean {
  const child = relative(root, file)
  return child === '' || (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`))
}

function validateProjectPath(path: string): string[] {
  const parts = path.split('/')
  if (!path || parts.some(part => !part || part === '.' || part === '..' || PROTECTED_SEGMENT.test(part))) {
    throw new Error('CLI patch references a protected or invalid workspace path.')
  }
  return parts
}

/** Read only the exact patch targets from a canonical owner-selected project. Never writes. */
export async function readCliPatchBaseFiles(workspaceRoot: string, patch: string): Promise<ReadonlyMap<string, string>> {
  if (!isAbsolute(workspaceRoot) || resolve(workspaceRoot) !== workspaceRoot) throw new TypeError('CLI patch workspace must be canonical and absolute.')
  const root = await realpath(workspaceRoot)
  if (root !== workspaceRoot) throw new Error('CLI patch workspace identity changed.')
  const targets = listCliUnifiedDiffTargets(patch)
  const map = new Map<string, string>()
  const seen = new Set<string>()
  let totalBytes = 0
  const handle = await openPatchWorkspace(root)
  try { for (const target of targets) {
    const key = process.platform === 'win32' ? target.path.toLocaleLowerCase('en-US') : target.path
    if (seen.has(key)) throw new Error('CLI patch contains paths that alias on this platform.')
    seen.add(key)
    const parts = validateProjectPath(target.path)
    let current = root
    for (let index = 0; index < parts.length; index++) {
      current = resolve(current, parts[index]!)
      if (!inside(root, current)) throw new Error('CLI patch path escapes the selected workspace.')
      try {
        const info = await lstat(current)
        if (info.isSymbolicLink()) throw new Error('CLI patch workspace paths may not traverse symbolic links.')
        if (index < parts.length - 1 && !info.isDirectory()) throw new Error('CLI patch path has a non-directory parent.')
        if (index === parts.length - 1 && target.operation === 'create') throw new Error('CLI patch create target already exists.')
        if (index === parts.length - 1 && !info.isFile()) throw new Error('CLI patch targets must be regular files.')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        if (target.operation !== 'create' || index !== parts.length - 1) throw new Error('CLI patch base file is missing.')
      }
    }
    if (target.operation === 'create') continue
    // The native handle resolves each component beneath the authorized root and
    // reads from the held file handle, rejecting links and oversized files.
    const remainingBytes = MAX_TOTAL_BYTES - totalBytes
    if (remainingBytes <= 0) throw new RangeError('CLI patch base files exceed the read limit.')
    const bytes = await handle.read(target.path, Math.min(MAX_FILE_BYTES, remainingBytes))
    if (bytes.byteLength > MAX_FILE_BYTES || bytes.byteLength > remainingBytes) throw new RangeError('CLI patch base files exceed the read limit.')
    totalBytes += bytes.byteLength
    let content: string
    try { content = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes) }
    catch { throw new TypeError('CLI patch accepts UTF-8 text files only.') }
    map.set(target.path, content)
  } } finally { await handle.close() }
  return map
}

/** Captures the committed base used by the sandbox and rejects dirty affected files before staging. */
export async function readCliPatchBaseSnapshot(workspaceRoot: string, patch: string): Promise<{head:string;baseFiles:ReadonlyMap<string,string>}> {
  if (!isAbsolute(workspaceRoot) || resolve(workspaceRoot) !== workspaceRoot) throw new TypeError('CLI patch workspace must be canonical and absolute.')
  const root=await realpath(workspaceRoot)
  if(root!==workspaceRoot) throw new Error('CLI patch workspace identity changed.')
  const targets=listCliUnifiedDiffTargets(patch)
  const head=(await runGit(root,['rev-parse','--verify','HEAD'])).trim()
  if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(head)) throw new Error('CLI patch validation requires a readable Git HEAD.')
  // Avoid `git status`: it can invoke repository-configured clean filters.
  // Compare the index to HEAD without inspecting or transforming worktree files.
  const status=(await runGit(root,['diff-index','--cached','--raw','--no-ext-diff','--no-textconv',head,'--',...targets.map(target=>target.path)])).trim()
  if(status) throw new Error('CLI patch targets have uncommitted or untracked changes; commit or restore them before preparing this patch.')
  // Ignored files do not appear in status. Require each existing target to be
  // tracked, and each create target to be absent from the index.
  const tracked=(await runGit(root,['ls-files','--stage','-z','--',...targets.map(target=>target.path)]))
  const indexed=new Map(tracked.split('\0').filter(Boolean).map(entry=>{
    const tab=entry.indexOf('\t')
    return [entry.slice(tab+1),entry.slice(0,tab)] as const
  }))
  for(const target of targets) {
    const entry=indexed.get(target.path)
    if(target.operation==='create' ? entry!==undefined : !entry || !/^100(?:644|755) [a-f0-9]+ 0$/.test(entry)) {
      throw new Error('CLI patch targets must match regular tracked files or new untracked paths.')
    }
  }
  const baseFiles=await readCliPatchBaseFiles(root,patch)
  // Git status can omit changes to assume-unchanged or skip-worktree entries.
  // Bind the actual bytes read to the indexed blob before accepting a base.
  for (const [name, content] of baseFiles) {
    const oid = indexed.get(name)?.split(' ')[1]
    if (!oid) throw new Error('CLI patch base is not tracked.')
    const bytes = Buffer.from(content, 'utf8')
    const blobHash = (value: Buffer) => createHash(oid.length === 64 ? 'sha256' : 'sha1')
      .update(`blob ${value.length}\0`).update(value).digest('hex')
    // Windows checkouts may use CRLF for an LF blob. Permit only that
    // deterministic text conversion, without invoking repository Git filters.
    const normalized = Buffer.from(content.replace(/\r\n/g, '\n'), 'utf8')
    if (blobHash(bytes) !== oid && blobHash(normalized) !== oid) {
      throw new Error('CLI patch base bytes differ from the Git index; prepare a clean checkout.')
    }
  }
  const finalHead=(await runGit(root,['rev-parse','--verify','HEAD'])).trim()
  const finalStatus=(await runGit(root,['diff-index','--cached','--raw','--no-ext-diff','--no-textconv',head,'--',...targets.map(target=>target.path)])).trim()
  if(finalHead!==head || finalStatus) throw new Error('CLI patch workspace changed while reading the base snapshot; prepare the patch again.')
  return {head,baseFiles}
}
