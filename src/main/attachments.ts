// Turns an attached file — including a whole project ZIP — into a bounded,
// readable digest that can travel as plain text to any provider. Providers only
// accept messages, so the attachment becomes context, not an upload.
import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { readZip } from './zip'
import { redactSecrets } from '../shared/redact'

/** Folders that never help a model understand a project. */
const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', 'target',
  'vendor', '__pycache__', '.venv', 'venv', '.next', '.nuxt', '.turbo',
  'coverage', '.idea', '.vscode', '.gradle', '.pytest_cache', '.mypy_cache',
  'Pods', 'DerivedData', '.dart_tool'
])

const IGNORED_FILES = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'composer.lock', 'Cargo.lock',
  '.DS_Store', 'Thumbs.db', '.gitignore', '.gitattributes'
])

const TEXT_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx', '.txt',
  '.css', '.scss', '.sass', '.less', '.html', '.htm', '.xml', '.yml', '.yaml',
  '.toml', '.ini', '.env', '.example', '.sql', '.py', '.rb', '.go', '.rs', '.java',
  '.kt', '.kts', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.php',
  '.sh', '.ps1', '.bat', '.dockerfile', '.gitignore', '.graphql', '.proto',
  '.vue', '.svelte', '.astro', '.prisma', '.lock'
])

export interface AttachmentLimits {
  /** Largest file the app will read at all. */
  maxFileBytes?: number
  /** Per-file bytes included in the digest. */
  maxPerFileChars?: number
  /** Total characters of the digest. */
  maxDigestChars?: number
  /** Entries decoded from a zip. */
  maxEntries?: number
}

const DEFAULTS: Required<AttachmentLimits> = {
  maxFileBytes: 64 * 1024 * 1024,
  maxPerFileChars: 12_000,
  maxDigestChars: 240_000,
  maxEntries: 4000
}

export interface AttachmentResult {
  name: string
  kind: 'zip' | 'text'
  bytes: number
  fileCount: number
  /** The text the model receives. */
  digest: string
  /** Files listed but left out of the digest. */
  omitted: number
  /** True when the digest hit a limit. */
  truncated: boolean
}

/** File names that usually hold secrets; they are left out of the digest. */
const SECRET_FILES =
  /^(?:\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.htpasswd|credentials(\.json|\.ya?ml|\.toml|\.ini)?|secrets?\.(json|ya?ml|toml)|application_default_credentials\.json|id_(?:rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(?:pem|key|p12|pfx|keystore|jks|kdbx)|.*\.tfvars(\.json)?|service-account.*\.json|.*\.tfstate(\.backup)?)$/i

function isIgnoredPath(path: string): boolean {
  const parts = path.split('/')
  if (parts.some((p) => IGNORED_DIRS.has(p))) return true
  const file = parts[parts.length - 1] ?? ''
  if (IGNORED_FILES.has(file)) return true
  if (file.endsWith('.min.js') || file.endsWith('.map')) return true
  // Never ship credentials to a provider: the digest goes to third-party models.
  if (SECRET_FILES.test(file)) return true
  return false
}

function looksBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8192))
  if (sample.includes(0)) return true
  let weird = 0
  for (const byte of sample) if (byte < 9 || (byte > 13 && byte < 32)) weird++
  return sample.length > 0 && weird / sample.length > 0.05
}

function fenceFor(path: string): string {
  const ext = extname(path).slice(1)
  return ext && TEXT_EXT.has(`.${ext}`) ? ext : ''
}

function indentTree(paths: string[], max: number): string {
  const lines: string[] = []
  for (const path of paths.slice(0, max)) lines.push(`  ${path}`)
  if (paths.length > max) lines.push(`  … mais ${paths.length - max} arquivos`)
  return lines.join('\n')
}

function clip(text: string, max: number): { text: string; clipped: boolean } {
  if (text.length <= max) return { text, clipped: false }
  return { text: text.slice(0, max), clipped: true }
}

/** Builds the digest from a list of already-decoded files. */
export function buildDigest(
  name: string,
  files: Array<{ path: string; text: string }>,
  totalBytes: number,
  limits: AttachmentLimits = {},
  omitted = 0
): AttachmentResult {
  const cfg = { ...DEFAULTS, ...limits }
  const included = files.filter((f) => !isIgnoredPath(f.path)).sort((a, b) => a.path.localeCompare(b.path))
  const header = [
    `Anexo: ${name}`,
    `${included.length} arquivos de texto${omitted ? `, ${omitted} omitidos` : ''} (${Math.round(totalBytes / 1024)} KB no arquivo)`,
    '',
    'Estrutura:',
    indentTree(included.map((f) => f.path), 300),
    '',
    'Conteúdo:'
  ].join('\n')

  let out = header
  let truncated = omitted > 0 || included.length > 300
  for (const file of included) {
    // Credentials can live inside ordinary files (config.json, source
    // constants); mask them before the text leaves for a provider.
    const body = clip(redactSecrets(file.text.replace(/\r\n/g, '\n')), cfg.maxPerFileChars)
    const block = `\n\n### ${file.path}\n\`\`\`${fenceFor(file.path)}\n${body.text}\n\`\`\``
    if (out.length + block.length > cfg.maxDigestChars) {
      out += `\n\n… digest truncado: ${included.length} arquivos, limite de ${cfg.maxDigestChars} caracteres atingido.`
      truncated = true
      break
    }
    out += block
    if (body.clipped) truncated = true
  }
  return {
    name,
    kind: 'zip',
    bytes: totalBytes,
    fileCount: included.length,
    digest: out,
    omitted,
    truncated
  }
}

/** Reads a project ZIP from memory and returns the digest. */
export function ingestZipBuffer(buf: Buffer, name: string, limits: AttachmentLimits = {}): AttachmentResult {
  const cfg = { ...DEFAULTS, ...limits }
  const zip = readZip(buf, { maxEntryBytes: Math.max(cfg.maxPerFileChars * 4, 256 * 1024), maxEntries: cfg.maxEntries })
  const files: Array<{ path: string; text: string }> = []
  let omitted = 0
  for (const entry of zip.entries) {
    if (isIgnoredPath(entry.path)) { omitted++; continue }
    if (!entry.data) { omitted++; continue }
    if (looksBinary(entry.data)) { omitted++; continue }
    files.push({ path: entry.path, text: entry.data.toString('utf8') })
  }
  const result = buildDigest(name, files, buf.length, limits, omitted)
  return { ...result, kind: 'zip', truncated: result.truncated || zip.truncated }
}

/** Reads any attached file: a project ZIP or a single text file. */
export async function ingestFile(path: string, limits: AttachmentLimits = {}): Promise<AttachmentResult> {
  const cfg = { ...DEFAULTS, ...limits }
  const info = await stat(path)
  if (info.size > cfg.maxFileBytes) {
    throw new Error(`Arquivo maior que o limite de ${Math.round(cfg.maxFileBytes / 1024 / 1024)} MB.`)
  }
  const buf = await readFile(path)
  const name = basename(path)
  if (extname(path).toLowerCase() === '.zip') return ingestZipBuffer(buf, name, limits)
  if (looksBinary(buf)) throw new Error('Arquivo binário: anexe um projeto .zip ou um arquivo de texto.')
  const result = buildDigest(name, [{ path: name, text: buf.toString('utf8') }], buf.length, limits)
  return { ...result, kind: 'text' }
}
