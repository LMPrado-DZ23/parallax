import { createHash, randomUUID } from 'node:crypto'
import { lstat, open, mkdir, realpath, rename, rm, rmdir, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, dirname, isAbsolute, parse, resolve } from 'node:path'

const REGISTRY_VERSION = 1
const MAX_PROJECTS = 256
const MAX_REGISTRY_BYTES = 2 * 1024 * 1024
const PROJECT_ID = /^parallax-[a-f0-9]{32}$/

export type Dz23ProjectUnavailableReason = 'directory_missing' | 'directory_changed' | 'directory_invalid'

export interface Dz23RegisteredProject {
  project_id: string
  name: string
  available: boolean
  reason?: Dz23ProjectUnavailableReason
}

interface ProjectRecord {
  project_id: string
  name: string
  canonical_path: string
  device: string
  inode: string
}

interface RegistryFile {
  version: 1
  projects: ProjectRecord[]
}

function identityPath(canonicalPath: string): string {
  return process.platform === 'win32' ? canonicalPath.toLocaleLowerCase('en-US') : canonicalPath
}

/** Legacy IDs remain readable so existing profile state is not silently reassigned. */
function legacyProjectIdFor(canonicalPath: string): string {
  const digest = createHash('sha256').update(identityPath(canonicalPath), 'utf8').digest('hex')
  return `parallax-${digest.slice(0, 32)}`
}

/** New IDs bind a local project profile to the exact registered directory identity. */
function projectIdFor(canonicalPath: string, device: string, inode: string): string {
  const identity = JSON.stringify(['parallax-project-v2', identityPath(canonicalPath), device, inode])
  const digest = createHash('sha256').update(identity, 'utf8').digest('hex')
  return `parallax-${digest.slice(0, 32)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export class Dz23ProjectRegistry {
  // Instances in the same desktop process share a queue per registry. The
  // filesystem lock remains necessary for other desktop processes.
  private static readonly writeQueues = new Map<string, Promise<void>>()
  private readonly filePath: string
  private queue: Promise<void> = Promise.resolve()

  constructor(filePath: string) {
    if (!isAbsolute(filePath) || resolve(filePath) === parse(resolve(filePath)).root) {
      throw new TypeError('project registry path must be an absolute non-root file path')
    }
    this.filePath = resolve(filePath)
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue
    let release!: () => void
    this.queue = new Promise<void>((resolveQueue) => { release = resolveQueue })
    await previous
    try {
      return await operation()
    } finally {
      release()
    }
  }

  private async load(): Promise<RegistryFile> {
    let text: string
    try {
      const entry = await lstat(this.filePath)
      if (!entry.isFile() || entry.isSymbolicLink() || entry.size > MAX_REGISTRY_BYTES) {
        throw new Error('DZ23 project registry is not a bounded regular file; it was preserved')
      }
      const handle = await open(this.filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const info = await handle.stat()
        if (!info.isFile() || info.dev !== entry.dev || info.ino !== entry.ino || info.size > MAX_REGISTRY_BYTES) {
          throw new Error('DZ23 project registry changed while opening; it was preserved')
        }
        const buffer = Buffer.alloc(MAX_REGISTRY_BYTES + 1)
        let length = 0
        while (length < buffer.length) {
          const {bytesRead} = await handle.read(buffer, length, buffer.length - length, length)
          if (!bytesRead) break
          length += bytesRead
        }
        if (length > MAX_REGISTRY_BYTES) throw new Error('DZ23 project registry exceeds its safe file limit')
        text = buffer.toString('utf8', 0, length)
      } finally { await handle.close() }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: REGISTRY_VERSION, projects: [] }
      throw error
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new Error('DZ23 project registry is corrupt; it was preserved and must be repaired before use')
    }
    if (!isRecord(parsed) || parsed.version !== REGISTRY_VERSION || !Array.isArray(parsed.projects) || parsed.projects.length > MAX_PROJECTS) {
      throw new Error('DZ23 project registry has an unsupported or corrupt schema; it was preserved')
    }

    const ids = new Set<string>()
    const identities = new Set<string>()
    const projects: ProjectRecord[] = []
    for (const value of parsed.projects) {
      if (!isRecord(value) || typeof value.project_id !== 'string' || !PROJECT_ID.test(value.project_id) ||
          typeof value.name !== 'string' || !value.name || value.name.length > 255 ||
          typeof value.canonical_path !== 'string' || !isAbsolute(value.canonical_path) ||
          typeof value.device !== 'string' || !/^\d+$/.test(value.device) ||
          typeof value.inode !== 'string' || !/^\d+$/.test(value.inode)) {
        throw new Error('DZ23 project registry contains an invalid project record; it was preserved')
      }
      const canonical = resolve(value.canonical_path)
      const comparisonPath = process.platform === 'win32' ? canonical.toLocaleLowerCase('en-US') : canonical
      const directoryIdentity = `${comparisonPath}\0${value.device}\0${value.inode}`
      if (canonical !== value.canonical_path || ids.has(value.project_id) || identities.has(directoryIdentity) ||
          (value.project_id !== legacyProjectIdFor(canonical) && value.project_id !== projectIdFor(canonical, value.device, value.inode))) {
        throw new Error('DZ23 project registry contains duplicate or inconsistent project identity; it was preserved')
      }
      ids.add(value.project_id)
      identities.add(directoryIdentity)
      projects.push({project_id: value.project_id, name: value.name, canonical_path: canonical, device: value.device, inode: value.inode})
    }
    return { version: REGISTRY_VERSION, projects }
  }

  private async save(registry: RegistryFile): Promise<void> {
    const serialized = `${JSON.stringify(registry, null, 2)}\n`
    if (Buffer.byteLength(serialized, 'utf8') > MAX_REGISTRY_BYTES) throw new Error('DZ23 project registry exceeds its safe file limit')
    await mkdir(dirname(this.filePath), { recursive: true })
    const tempPath = `${this.filePath}.tmp-${process.pid}-${randomUUID()}`
    const handle = await open(tempPath, 'wx', 0o600)
    try {
      await handle.writeFile(serialized, 'utf8')
      await handle.sync()
    } catch (error) {
      await handle.close().catch(() => undefined)
      await rm(tempPath, { force: true }).catch(() => undefined)
      throw error
    }
    await handle.close()
    try {
      await rename(tempPath, this.filePath)
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      throw error
    }
  }

  /** Serialize read-modify-write across desktop processes. Never remove a lock
   * whose ownership cannot be established after a crash. */
  private async withWriteLock<T>(operation: () => Promise<T>): Promise<T> {
    const previous = Dz23ProjectRegistry.writeQueues.get(this.filePath) ?? Promise.resolve()
    let release!: () => void
    const current = new Promise<void>(resolveQueue => { release = resolveQueue })
    Dz23ProjectRegistry.writeQueues.set(this.filePath, current)
    await previous
    try { return await this.withFilesystemWriteLock(operation) }
    finally {
      release()
      if (Dz23ProjectRegistry.writeQueues.get(this.filePath) === current) Dz23ProjectRegistry.writeQueues.delete(this.filePath)
    }
  }

  private async withFilesystemWriteLock<T>(operation: () => Promise<T>): Promise<T> {
    await mkdir(dirname(this.filePath), {recursive: true})
    const lock = `${this.filePath}.lock`
    const deadline = Date.now() + 5000
    while (true) {
      try { await mkdir(lock); break }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        // Windows may return EPERM for an existing directory during a race.
        if (code !== 'EEXIST' && !(process.platform === 'win32' && code === 'EPERM'
            && await lstat(lock).then(entry => entry.isDirectory(), () => true))) throw error
        if (Date.now() >= deadline) throw new Error('Project registry is locked; inspect the lock before retrying')
        await new Promise(resolveDelay => setTimeout(resolveDelay, 25))
      }
    }
    try { return await operation() }
    finally { await rmdir(lock) }
  }

  private async identify(selectedPath: string): Promise<ProjectRecord> {
    if (typeof selectedPath !== 'string' || !isAbsolute(selectedPath) || selectedPath.includes('\0')) {
      throw new TypeError('selected project directory must be an absolute path')
    }
    const canonical = await realpath(selectedPath)
    if (canonical === parse(canonical).root) throw new TypeError('a filesystem root cannot be registered as a project')
    const info = await stat(canonical, { bigint: true })
    if (!info.isDirectory()) throw new TypeError('selected project path must be a directory')
    return {
      project_id: projectIdFor(canonical, String(info.dev), String(info.ino)),
      name: basename(canonical) || canonical,
      canonical_path: canonical,
      device: String(info.dev),
      inode: String(info.ino),
    }
  }

  private async availability(record: ProjectRecord): Promise<Dz23ProjectUnavailableReason | undefined> {
    let info
    try {
      const canonical = await realpath(record.canonical_path)
      info = await stat(canonical, { bigint: true })
      if (!info.isDirectory()) return 'directory_invalid'
      if (canonical !== record.canonical_path || String(info.dev) !== record.device || String(info.ino) !== record.inode) return 'directory_changed'
      return undefined
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'directory_missing' : 'directory_invalid'
    }
  }

  async list(): Promise<Dz23RegisteredProject[]> {
    return this.exclusive(async () => {
      const registry = await this.load()
      return Promise.all(registry.projects.map(async (project) => {
        const reason = await this.availability(project)
        return {project_id: project.project_id, name: project.name, available: !reason, ...(reason ? {reason} : {})}
      }))
    })
  }

  /** Called only after the owner chooses a directory in the trusted OS dialog. */
  async register(selectedPath: string): Promise<Dz23RegisteredProject> {
    return this.exclusive(() => this.withWriteLock(async () => {
      const project = await this.identify(selectedPath)
      const registry = await this.load()
      const existing = registry.projects.find((entry) => entry.canonical_path === project.canonical_path &&
        entry.device === project.device && entry.inode === project.inode)
      if (existing) return {project_id: existing.project_id, name: project.name, available: true}
      if (registry.projects.length >= MAX_PROJECTS) throw new Error(`At most ${MAX_PROJECTS} local projects can be registered`)
      registry.projects = [...registry.projects, project]
      await this.save(registry)
      return {project_id: project.project_id, name: project.name, available: true}
    }))
  }

  /** Resolve a renderer-supplied id only after proving it belongs to a registered, unchanged directory. */
  async resolve(projectId: string): Promise<{ project_id: string; name: string; path: string }> {
    if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) throw new TypeError('project_id is invalid')
    return this.exclusive(async () => {
      const project = (await this.load()).projects.find((entry) => entry.project_id === projectId)
      if (!project) throw new Error('project is not registered in this Parallax profile')
      const reason = await this.availability(project)
      if (reason) throw new Error(`registered project directory is unavailable (${reason}); choose it again to re-verify`)
      return {project_id: project.project_id, name: project.name, path: project.canonical_path}
    })
  }
}
