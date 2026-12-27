import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type { Dz23ProjectInspection } from '../shared/bridge'

const execFileAsync = promisify(execFile)
const MAX_STATUS_BYTES = 512 * 1024
// Windows Git process startup can take several seconds under system load.
const GIT_TIMEOUT_MS = 30_000

interface GitFailure extends Error {
  code?: string | number
  killed?: boolean
  stderr?: string | Buffer
}

function gitEnvironment(): NodeJS.ProcessEnv {
  const allowed = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|OS)$/i
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => allowed.test(key) && value !== undefined))
  return {...env, GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0'}
}

async function git(args: string[], cwd: string): Promise<string> {
  const {stdout} = await execFileAsync('git', [
    '--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args,
  ], {cwd, env: gitEnvironment(), encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer: MAX_STATUS_BYTES, windowsHide: true})
  return stdout
}

function gitFailure(error: unknown): Dz23ProjectInspection['repository'] {
  const failure = error as GitFailure
  if (failure.code === 'ENOENT') return {status: 'unavailable', reason: 'git_unavailable'}
  if (failure.killed || failure.code === 'ETIMEDOUT') return {status: 'unavailable', reason: 'timeout'}
  if (failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return {status: 'unavailable', reason: 'output_limit'}
  const diagnostic = Buffer.isBuffer(failure.stderr) ? failure.stderr.toString('utf8') : failure.stderr ?? ''
  if (failure.code === 128 && /not a git repository/i.test(diagnostic)) return {status: 'not_git'}
  return {status: 'unavailable', reason: 'inspection_failed'}
}

function containsPath(root: string, candidate: string): boolean {
  const child = relative(root, candidate)
  return child === '' || (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`))
}

export function parseGitStatus(output: string) {
  let branch: string | null = null
  let head: string | null = null
  let staged = 0
  let unstaged = 0
  let untracked = 0
  let conflicted = 0
  let changed = 0

  const records = output.split('\0').filter(Boolean)
  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    if (record.startsWith('# branch.head ')) {
      const value = record.slice('# branch.head '.length)
      branch = value === '(detached)' || value === '(unknown)' ? null : value
      continue
    }
    if (record.startsWith('# branch.oid ')) {
      const value = record.slice('# branch.oid '.length)
      head = /^[a-f0-9]{40,64}$/i.test(value) ? value : null
      continue
    }
    if (record.startsWith('? ')) {
      untracked++
      changed++
      continue
    }
    if (record.startsWith('u ')) {
      conflicted++
      changed++
      continue
    }
    if (record.startsWith('1 ') || record.startsWith('2 ')) {
      const xy = record.split(' ', 3)[1]
      if (!xy || xy.length !== 2) throw new Error('Git returned malformed porcelain status')
      if (xy[0] !== '.') staged++
      if (xy[1] !== '.') unstaged++
      changed++
      // Porcelain v2 -z places a rename/copy's original path in the next NUL field.
      if (record.startsWith('2 ')) index++
    }
  }
  return {branch, head, staged, unstaged, untracked, conflicted, changed}
}

/** Inspect only Git identity and status for a project already resolved by the trusted registry. */
export async function inspectDz23Project(project: {project_id: string; name: string; path: string}): Promise<Dz23ProjectInspection> {
  if (!project || typeof project.project_id !== 'string' || typeof project.name !== 'string' ||
      typeof project.path !== 'string' || !isAbsolute(project.path) || resolve(project.path) !== project.path) {
    throw new TypeError('a trusted, canonical registered project is required')
  }

  let repository: Dz23ProjectInspection['repository']
  try {
    const up = (await git(['rev-parse', '--show-cdup'], project.path)).replace(/[\r\n]+$/, '')
    if (up && up.split(/[\\/]/).filter(Boolean).some((part) => part !== '..')) throw new Error('Git returned an invalid repository prefix')
    const repositoryRoot = await realpath(resolve(project.path, up))
    const canonicalProject = await realpath(project.path)
    const comparisonRoot = process.platform === 'win32' ? repositoryRoot.toLowerCase() : repositoryRoot
    const comparisonProject = process.platform === 'win32' ? canonicalProject.toLowerCase() : canonicalProject
    if (!containsPath(comparisonRoot, comparisonProject)) throw new Error('Git returned a repository root outside the selected project')
    if (process.platform !== 'win32' && canonicalProject !== project.path) throw new Error('Selected project path changed during Git inspection')
    // Git status otherwise includes the entire repository even when the
    // registered workspace is a nested directory.
    const output = await git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--', '.'], project.path)
    repository = {status: 'git', root: repositoryRoot, ...parseGitStatus(output)}
  } catch (error) {
    repository = gitFailure(error)
  }
  return {project_id: project.project_id, name: project.name, root: project.path, repository}
}
