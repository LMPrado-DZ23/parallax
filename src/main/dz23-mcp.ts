import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve } from 'node:path'
import { dz23RuntimeEnvironment, resolveDz23Node, type Dz23ProviderVerificationBudget } from './dz23-runtime'
import type { LocalProviderGateway } from './dz23-provider-gateway'
import type { Dz23CliInventory, Dz23CliInventoryEntry, Dz23MissionStatus, Dz23PersistedJobStatus, Dz23WorkspaceSearchResult } from '../shared/bridge'

function defaultDz23RuntimeRoot(): string {
  const candidates = [
    resolve(__dirname, '../dz23-runtime'),
    resolve(__dirname, '../../integrations/agents-runtime'),
  ]
  const found = candidates.find(candidate => existsSync(join(candidate, 'src/index.js')))
  if (!found) throw new Error('Parallax DZ23 runtime is missing; build the local runtime bundle before launching packaged flows')
  return found
}

export interface Dz23RuntimeStatus {
  available: boolean
  nodeVersion?: string
  tools?: string[]
  reason?: 'node_runtime_unsupported' | 'runtime_start_failed' | 'mcp_handshake_failed'
}

export interface Dz23MissionList {
  missions: unknown[]
  total: number
  next_cursor?: string
}

/** Read the runtime's sanitized CLI discovery catalog without running a CLI or model. */
export async function readDz23CliInventory(options: {
  env?: NodeJS.ProcessEnv
  runtimeRoot?: string
  timeoutMs?: number
  tempRoot?: string
} = {}): Promise<Dz23CliInventory> {
  if (options.tempRoot !== undefined && (!isAbsolute(options.tempRoot) || resolve(options.tempRoot) === parse(resolve(options.tempRoot)).root)) {
    throw new TypeError('tempRoot must be an absolute, non-root directory')
  }
  const tempRoot = resolve(options.tempRoot ?? tmpdir())
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const stateDir = await mkdtemp(join(tempRoot, 'parallax-dz23-cli-inventory-'))
  const transport = new StdioClientTransport({command: runtime.executable,
    args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--read-only'], cwd: runtimeRoot,
    env: dz23RuntimeEnvironment(env, stateDir, runtime.runAsElectron), stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-cli-inventory', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 15_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 CLI inventory connection timed out')
    const runtimeTools = await withTimeout(client.listTools(), timeoutMs, 'DZ23 CLI inventory tool list timed out')
    const toolNames = runtimeTools.tools.map((tool) => tool.name)
    if (toolNames.length > 100 || toolNames.some((name) => typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(name))
        || new Set(toolNames).size !== toolNames.length) throw new Error('DZ23 returned an invalid runtime tool list')
    const response = await withTimeout(client.callTool({name: 'cli_inventory', arguments: {}}), timeoutMs, 'DZ23 CLI inventory request timed out')
    if (response.isError) throw new Error('DZ23 CLI inventory request failed')
    const data = response.structuredContent as Partial<Dz23CliInventory> | undefined
    if (!data || !Array.isArray(data.discovered) || data.discovered.length > 100) throw new Error('DZ23 returned an invalid CLI inventory')
    const discovered = data.discovered.map((candidate): Dz23CliInventoryEntry => {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('DZ23 returned an invalid CLI inventory entry')
      const entry = candidate as unknown as Record<string, unknown>
      const validText = (value: unknown, max: number) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\0\r\n]/.test(value)
      if (!validText(entry.id, 64) || !/^[a-z0-9][a-z0-9-]*$/.test(entry.id as string)
          || !(entry.desktop_id === null || (typeof entry.desktop_id === 'string' && validText(entry.desktop_id, 64) && /^[a-z0-9][a-z0-9._-]*$/.test(entry.desktop_id)))
          || !(entry.version === null || (typeof entry.version === 'string' && validText(entry.version, 128) && /^\d+\.\d+(?:\.\d+)?(?:[-.][0-9A-Za-z]+)?$/.test(entry.version)))
          || !['not_applicable', 'not_checked', 'not_detected', 'not_reported', 'reported'].includes(String(entry.version_state))
          || (entry.desktop_id === null && entry.version_state !== 'not_applicable')
          || (entry.version_state === 'reported') !== (typeof entry.version === 'string')
          || (entry.version_state === 'not_detected' && (entry.installed !== false || entry.desktop_id === null))
          || (entry.version_state === 'not_reported' && (entry.installed !== true || entry.desktop_id === null))
          || (entry.version_state === 'not_checked' && (entry.desktop_id === null || entry.installed !== true))
          || !Array.isArray(entry.aliases) || entry.aliases.length > 12 || entry.aliases.some(alias => !validText(alias, 64))
          || !validText(entry.label, 160) || !validText(entry.category, 40) || typeof entry.installed !== 'boolean'
          || !Array.isArray(entry.matches) || entry.matches.length > 12
          || typeof entry.text_response_adapter !== 'boolean' || entry.agent_task_adapter !== false
          || entry.capability !== (entry.text_response_adapter ? 'text_response_only' : 'discovery_only')
          || entry.authentication_state !== 'not_checked' || entry.task_adapter_state !== 'unavailable' || entry.verification_state !== 'not_run'
          || entry.next_check !== (!entry.installed ? 'install_cli_then_refresh' : entry.version_state === 'not_checked'
            ? 'desktop_cli_version_scan_required' : entry.version_state === 'not_reported'
              ? 'check_cli_version_output' : entry.text_response_adapter
            ? 'text_response_only_task_adapter_unavailable' : 'task_adapter_and_policy_verification_required')
          || entry.status !== (!entry.installed ? 'cli_not_detected' : entry.text_response_adapter
            ? 'text_response_adapter_only' : 'cli_detected_task_execution_unavailable')) {
        throw new Error('DZ23 returned a CLI inventory entry outside the supported contract')
      }
      const matches = entry.matches.map(match => {
        if (!match || typeof match !== 'object' || Array.isArray(match)) throw new Error('DZ23 returned an invalid CLI executable match')
        const item = match as Record<string, unknown>
        if (!validText(item.alias, 64) || !validText(item.executable, 128) || /[\\/]/.test(item.executable as string)) {
          throw new Error('DZ23 returned an unsafe CLI executable match')
        }
        return {alias: item.alias as string, executable: item.executable as string}
      })
      if (Boolean(entry.installed) !== (matches.length > 0)) throw new Error('DZ23 CLI inventory installation status does not match executable discoveries')
      return {id: entry.id as string, desktop_id: entry.desktop_id as string | null, version: entry.version as string | null,
        version_state: entry.version_state as Dz23CliInventoryEntry['version_state'], aliases: entry.aliases as string[], label: entry.label as string, category: entry.category as string,
        installed: entry.installed as boolean, matches, text_response_adapter: entry.text_response_adapter as boolean,
        agent_task_adapter: false, capability: entry.capability as Dz23CliInventoryEntry['capability'],
        authentication_state: 'not_checked', task_adapter_state: 'unavailable', verification_state: 'not_run',
        next_check: entry.next_check as Dz23CliInventoryEntry['next_check'], status: entry.status as Dz23CliInventoryEntry['status']}
    })
    if (new Set(discovered.map(entry => entry.id)).size !== discovered.length) throw new Error('DZ23 returned duplicate CLI inventory IDs')
    let desktopTaskAdapters: Dz23CliInventory['desktop_task_adapters']
    if (data.desktop_task_adapters !== undefined) {
      if (!Array.isArray(data.desktop_task_adapters) || data.desktop_task_adapters.length > 32) throw new Error('DZ23 returned an invalid desktop CLI task adapter inventory')
      const adapterIds = new Set<string>()
      desktopTaskAdapters = data.desktop_task_adapters.map(candidate => {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('DZ23 returned an invalid desktop CLI task adapter entry')
        const entry = candidate as unknown as Record<string, unknown>
        const validVersion = entry.version === null || (typeof entry.version === 'string' && /^\d+\.\d+(?:\.\d+)?(?:[-.][0-9A-Za-z]+)?$/.test(entry.version))
        if (typeof entry.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(entry.id) || adapterIds.has(entry.id)
            || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 128
            || typeof entry.installed !== 'boolean' || !validVersion
            || !['adapter_present', 'not_detected', 'detected_but_unavailable'].includes(String(entry.adapter_state))
            || entry.adapter_state === 'adapter_present' && entry.installed !== true
            || entry.adapter_state === 'not_detected' && entry.installed !== false
            || entry.adapter_state === 'detected_but_unavailable' && entry.installed !== true
            || entry.authentication_state !== 'not_checked' || entry.mission_execution_state !== 'not_run'
            || !Array.isArray(entry.supported_roles) || entry.supported_roles.length !== 2
            || new Set(entry.supported_roles).size !== 2 || !entry.supported_roles.includes('reviewer') || !entry.supported_roles.includes('worker')) {
          throw new Error('DZ23 returned a desktop CLI task adapter entry outside the supported contract')
        }
        adapterIds.add(entry.id)
        return {id: entry.id, name: entry.name, installed: entry.installed, adapter_state: entry.adapter_state as NonNullable<Dz23CliInventory['desktop_task_adapters']>[number]['adapter_state'],
          version: entry.version as string | null, authentication_state: 'not_checked', mission_execution_state: 'not_run', supported_roles: ['reviewer', 'worker']}
      })
    }
    return {runtime: {nodeVersion: runtime.version, tools: toolNames.sort()}, discovered,
      ...(desktopTaskAdapters !== undefined ? {desktop_task_adapters: desktopTaskAdapters} : {})}
  } finally {
    try { await closeRuntimeProcess(transport, () => client.close()) }
    finally { await rm(stateDir, {recursive: true, force: true, maxRetries: 3, retryDelay: 50}).catch(() => undefined) }
  }
}

const DZ23_PROJECT_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
const DZ23_MISSION_STATUSES = new Set(['active', 'partial', 'blocked', 'paused', 'done', 'completed', 'failed', 'cancelled'])
const DZ23_JOB_STATUSES = new Set(['queued', 'running', 'retry_wait', 'paused', 'completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'superseded'])

function isBoundedIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 32 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString() === value
}

/** Keep each registered project's persistent DZ23 state in its own profile-local store. */
export function dz23ProjectStateDir(stateRoot: string, projectId: string): string {
  if (!stateRoot || !isAbsolute(stateRoot) || resolve(stateRoot) === parse(resolve(stateRoot)).root) {
    throw new TypeError('stateRoot must be an absolute, non-root directory')
  }
  if (typeof projectId !== 'string' || !DZ23_PROJECT_ID.test(projectId)) {
    throw new TypeError('projectId must be a valid DZ23 project identifier')
  }
  return join(resolve(stateRoot), 'projects', projectId)
}

declare const __dirname: string

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs) }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function closeRuntimeProcess(transport: StdioClientTransport, closeClient: () => Promise<void>): Promise<void> {
  const pid = transport.pid
  await closeClient().catch(() => undefined)
  await transport.close().catch(() => undefined)
  if (pid === null) return

  const deadline = Date.now() + 5_000
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0)
      await new Promise((resolveWait) => setTimeout(resolveWait, 50))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return
      throw error
    }
  }
  throw new Error(`DZ23 runtime process ${pid} did not exit after MCP transport close`)
}

export async function inspectDz23Runtime(options: {
  env?: NodeJS.ProcessEnv
  runtimeRoot?: string
  connectTimeoutMs?: number
  tempRoot?: string
} = {}): Promise<Dz23RuntimeStatus> {
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) return { available: false, reason: 'node_runtime_unsupported' }

  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const entry = resolve(runtimeRoot, 'src/index.js')
  const isolatedStateDir = await mkdtemp(join(options.tempRoot ?? tmpdir(), 'parallax-dz23-diagnostic-'))
  const transport = new StdioClientTransport({
    command: runtime.executable,
    args: [entry, '--stdio', '--read-only'],
    cwd: runtimeRoot,
    env: dz23RuntimeEnvironment(env, isolatedStateDir, runtime.runAsElectron),
    stderr: 'pipe',
  })
  const client = new Client({ name: 'parallax-dz23-diagnostics', version: '0.4.6' }, { capabilities: {} })
  const timeoutMs = options.connectTimeoutMs ?? 10_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'MCP handshake timed out')
    const result = await withTimeout(client.listTools(), timeoutMs, 'MCP tools/list timed out')
    return { available: true, nodeVersion: runtime.version, tools: result.tools.map((tool) => tool.name).sort() }
  } catch {
    return { available: false, nodeVersion: runtime.version, reason: 'mcp_handshake_failed' }
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
    await rm(isolatedStateDir, {recursive: true, force: true, maxRetries: 3, retryDelay: 50}).catch(() => undefined)
  }
}

/** Fixed, read-only bridge. The renderer cannot select a tool; the caller must bind reads to one registered project. */
export async function listParallaxMissions(options: {
  stateDir: string
  projectId: string
  env?: NodeJS.ProcessEnv
  runtimeRoot?: string
  limit?: number
  cursor?: string
  timeoutMs?: number
}): Promise<Dz23MissionList> {
  const limit = options.limit ?? 50
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new TypeError('limit must be an integer from 1 to 200')
  if (typeof options.projectId !== 'string' || !DZ23_PROJECT_ID.test(options.projectId)) throw new TypeError('projectId must be a valid DZ23 project identifier')
  if (!options.stateDir || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) {
    throw new TypeError('stateDir must be an absolute, non-root directory')
  }
  if (options.cursor !== undefined && !/^\d{1,16}$/.test(options.cursor)) throw new TypeError('cursor must be a numeric offset of at most 16 digits')
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const transport = new StdioClientTransport({command: runtime.executable, args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--read-only'],
    cwd: runtimeRoot, env: dz23RuntimeEnvironment(env, resolve(options.stateDir), runtime.runAsElectron), stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-mission-reader', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 30_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 mission list connection timed out')
    const response = await withTimeout(client.callTool({name: 'mission_list', arguments: {
      project_id: options.projectId, limit, ...(options.cursor ? {cursor: options.cursor} : {}),
    }}), timeoutMs, 'DZ23 mission list request timed out')
    if (response.isError) throw new Error('DZ23 mission list request failed')
    const data = response.structuredContent as Partial<Dz23MissionList> | undefined
    if (!data || !Array.isArray(data.missions) || data.missions.length > limit || typeof data.total !== 'number' || !Number.isSafeInteger(data.total) || data.total < 0 || data.total < data.missions.length) throw new Error('DZ23 returned an invalid mission list')
    const missions = data.missions.map((candidate) => {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('DZ23 returned an invalid mission list')
      const item = candidate as Record<string, unknown>
      if (item.project_id !== options.projectId || typeof item.mission_id !== 'string' || !DZ23_PROJECT_ID.test(item.mission_id) ||
        typeof item.status !== 'string' || !DZ23_MISSION_STATUSES.has(item.status) || typeof item.goal !== 'string' || item.goal.length > 20_000 ||
        typeof item.next_action !== 'string' || item.next_action.length > 20_000 ||
        (item.updated_at !== undefined && !isBoundedIsoDate(item.updated_at))) {
        throw new Error('DZ23 returned an invalid mission list')
      }
      return {project_id: options.projectId, mission_id: item.mission_id, status: item.status,
        goal: item.goal, next_action: item.next_action, ...(typeof item.updated_at === 'string' ? {updated_at: item.updated_at} : {})}
    })
    const nextCursor = data.next_cursor
    if (nextCursor !== undefined && (typeof nextCursor !== 'string' || !/^\d{1,16}$/.test(nextCursor))) throw new Error('DZ23 returned an invalid mission list')
    return {missions, total: data.total, ...(typeof nextCursor === 'string' ? {next_cursor: nextCursor} : {})}
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
  }
}

/** Run the embedded MCP workspace_search tool with exactly one registered project root. */
export async function searchParallaxWorkspace(options: {
  projectId: string
  workspaceRoot: string
  query: string
  regex?: boolean
  maxResults?: number
  stateDir: string
  env?: NodeJS.ProcessEnv
  runtimeRoot?: string
  timeoutMs?: number
}): Promise<Dz23WorkspaceSearchResult> {
  if (typeof options.projectId !== 'string' || !DZ23_PROJECT_ID.test(options.projectId)) throw new TypeError('projectId must be a valid DZ23 project identifier')
  if (typeof options.workspaceRoot !== 'string' || !isAbsolute(options.workspaceRoot) || options.workspaceRoot.includes('\0')
      || resolve(options.workspaceRoot) === parse(resolve(options.workspaceRoot)).root) throw new TypeError('workspaceRoot must be an absolute non-root directory')
  if (typeof options.query !== 'string' || !options.query.trim() || options.query.length > 2000 || options.query.includes('\0')) throw new TypeError('query must contain 1 to 2000 characters')
  if (options.regex !== undefined && typeof options.regex !== 'boolean') throw new TypeError('regex must be a boolean')
  const maxResults = options.maxResults ?? 50
  if (!Number.isSafeInteger(maxResults) || maxResults < 1 || maxResults > 100) throw new TypeError('maxResults must be an integer from 1 to 100')
  if (!options.stateDir || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) throw new TypeError('stateDir must be an absolute, non-root directory')

  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const workspaceRoot = resolve(options.workspaceRoot)
  const runtimeEnv = dz23RuntimeEnvironment(env, resolve(options.stateDir), runtime.runAsElectron, undefined, undefined, undefined, [workspaceRoot])
  const transport = new StdioClientTransport({command: runtime.executable, args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--read-only'],
    cwd: runtimeRoot, env: runtimeEnv, stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-workspace-search', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 15_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 workspace search connection timed out')
    const response = await withTimeout(client.callTool({name: 'workspace_search', arguments: {
      workspace: workspaceRoot, query: options.query, regex: options.regex ?? false, max_results: maxResults,
    }}), timeoutMs, 'DZ23 workspace search timed out')
    if (response.isError) {
      const error = (response.structuredContent as {error?: {code?: unknown; message?: unknown}} | undefined)?.error
      const code = typeof error?.code === 'string' ? error.code.slice(0, 80) : 'tool_error'
      const message = typeof error?.message === 'string' ? error.message.replace(/[\r\n\t]+/g, ' ').slice(0, 300) : 'Workspace search failed'
      throw new Error(`DZ23 workspace search failed (${code}): ${message}`)
    }
    const data = response.structuredContent as Record<string, unknown> | undefined
    if (!data || data.workspace !== workspaceRoot || data.query !== options.query || !Array.isArray(data.results)
        || data.results.length > maxResults || !Number.isSafeInteger(data.files_scanned) || Number(data.files_scanned) < 0
        || Number(data.files_scanned) > 20_000 || (data.file_limit_reached !== undefined && typeof data.file_limit_reached !== 'boolean')
        || (data.time_limit_reached !== undefined && typeof data.time_limit_reached !== 'boolean')) {
      throw new Error('DZ23 returned an invalid workspace search result')
    }
    const results = data.results.map(candidate => {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error('DZ23 returned an invalid workspace search result')
      const item = candidate as Record<string, unknown>
      if (typeof item.path !== 'string' || item.path.includes('\0') || !Number.isSafeInteger(item.line) || Number(item.line) < 1
          || typeof item.text !== 'string' || item.text.length > 4000) throw new Error('DZ23 returned an invalid workspace search result')
      const pathValue = isAbsolute(item.path) ? relative(workspaceRoot, resolve(item.path)) : item.path
      const portablePath = pathValue.replace(/\\/g, '/')
      if (!portablePath || portablePath.split('/').includes('..') || portablePath.startsWith('/')
          || /^[A-Za-z]:/.test(portablePath) || isAbsolute(pathValue)) throw new Error('DZ23 returned a path outside the authorized workspace')
      return {path: portablePath, line: Number(item.line), text: item.text}
    })
    return {project_id: options.projectId, query: options.query, results, files_scanned: Number(data.files_scanned),
      ...(data.file_limit_reached === true ? {file_limit_reached: true} : {}),
      ...(data.time_limit_reached === true ? {time_limit_reached: true} : {})}
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
  }
}

/** Read a bounded mission summary from a project's isolated local state store. */
export async function getParallaxMissionStatus(options: {
  stateDir: string
  projectId: string
  missionId: string
  env?: NodeJS.ProcessEnv
  runtimeRoot?: string
  timeoutMs?: number
}): Promise<Dz23MissionStatus> {
  const validId = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
  if (typeof options.projectId !== 'string' || !DZ23_PROJECT_ID.test(options.projectId)) throw new TypeError('projectId must be a valid DZ23 project identifier')
  if (typeof options.missionId !== 'string' || !validId.test(options.missionId)) throw new TypeError('missionId must be a valid DZ23 mission identifier')
  if (!options.stateDir || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) {
    throw new TypeError('stateDir must be an absolute, non-root directory')
  }
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const transport = new StdioClientTransport({command: runtime.executable, args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--read-only'],
    cwd: runtimeRoot, env: dz23RuntimeEnvironment(env, resolve(options.stateDir), runtime.runAsElectron), stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-mission-reader', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 10_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 mission status connection timed out')
    const response = await withTimeout(client.callTool({name: 'mission_status', arguments: {
      project_id: options.projectId, mission_id: options.missionId, events_limit: 1, include_outputs: false,
    }}), timeoutMs, 'DZ23 mission status request timed out')
    if (response.isError) throw new Error('DZ23 mission status request failed')
    const data = response.structuredContent as { state?: unknown } | undefined
    if (!data?.state || typeof data.state !== 'object' || Array.isArray(data.state)) throw new Error('DZ23 returned an invalid mission status')
    const state = data.state as Record<string, unknown>
    if (state.project_id !== options.projectId || state.mission_id !== options.missionId || typeof state.status !== 'string' ||
      !DZ23_MISSION_STATUSES.has(state.status)) {
      throw new Error('DZ23 returned mission state outside the requested project and mission')
    }
    if (!Array.isArray(state.job_receipts) || state.job_receipts.length > 33 || typeof state.job_receipts_truncated !== 'boolean') throw new Error('DZ23 returned invalid persisted job receipts')
    const jobReceipts = state.job_receipts.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('DZ23 returned invalid persisted job receipts')
      const receipt = item as Record<string, unknown>
      if (receipt.project_id !== options.projectId || receipt.mission_id !== options.missionId
          || typeof receipt.job_id !== 'string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.job_id)
          || typeof receipt.status !== 'string' || !DZ23_JOB_STATUSES.has(receipt.status)) {
        throw new Error('DZ23 returned invalid persisted job receipts')
      }
      if (receipt.idempotency_key_sha256 !== undefined && (typeof receipt.idempotency_key_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.idempotency_key_sha256))) {
        throw new Error('DZ23 returned invalid idempotency receipt digest')
      }
      if (receipt.resumed_as !== undefined && (typeof receipt.resumed_as !== 'string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.resumed_as))) {
        throw new Error('DZ23 returned an invalid resumed job reference')
      }
      return {project_id: options.projectId, mission_id: options.missionId, job_id: receipt.job_id, status: receipt.status as Dz23PersistedJobStatus,
        ...(typeof receipt.resumed_as === 'string' ? {resumed_as: receipt.resumed_as} : {}),
        ...(typeof receipt.idempotency_key_sha256 === 'string' ? {idempotency_key_sha256: receipt.idempotency_key_sha256} : {})}
    })
    if (new Set(jobReceipts.map(receipt => receipt.job_id)).size !== jobReceipts.length) throw new Error('DZ23 returned duplicate persisted job receipts')
    const proposalResponse = await withTimeout(client.callTool({name: 'mission_staged_proposals', arguments: {
      project_id: options.projectId, mission_id: options.missionId,
    }}), timeoutMs, 'DZ23 staged proposal request timed out')
    if (proposalResponse.isError) throw new Error('DZ23 staged proposal request failed')
    const proposalData = proposalResponse.structuredContent as {project_id?: unknown; mission_id?: unknown; plan_hash?: unknown; proposal_digest?: unknown; proposals?: unknown} | undefined
    if (proposalData?.project_id !== options.projectId || proposalData.mission_id !== options.missionId
        || (proposalData.plan_hash !== null && (typeof proposalData.plan_hash !== 'string' || !/^[a-f0-9]{64}$/.test(proposalData.plan_hash)))
        || typeof proposalData.proposal_digest !== 'string' || !/^[a-f0-9]{64}$/.test(proposalData.proposal_digest)
        || !Array.isArray(proposalData.proposals) || proposalData.proposals.length > 30) {
      throw new Error('DZ23 returned invalid staged proposals')
    }
    let proposalBytes = 0
    const stagedProposals = proposalData.proposals.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('DZ23 returned invalid staged proposals')
      const proposal = item as Record<string, unknown>
      if (typeof proposal.task_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(proposal.task_id)
          || typeof proposal.title !== 'string' || proposal.title.length > 200 || !Array.isArray(proposal.changes)
          || proposal.changes.length > 128) throw new Error('DZ23 returned invalid staged proposals')
      const changes = proposal.changes.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('DZ23 returned invalid staged proposal file')
        const change = item as Record<string, unknown>
        if (typeof change.path !== 'string' || change.path.startsWith('/') || change.path.includes('\\')
            || change.path.split('/').some(segment => !segment || segment === '.' || segment === '..')
            || typeof change.content !== 'string' || typeof change.baseSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(change.baseSha256)
            || typeof change.stagedSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(change.stagedSha256)
            || createHash('sha256').update(change.content, 'utf8').digest('hex') !== change.stagedSha256) {
          throw new Error('DZ23 returned an invalid staged proposal file')
        }
        const bytes = Buffer.byteLength(change.content, 'utf8')
        proposalBytes += bytes
        if (bytes > 256 * 1024 || proposalBytes > 1024 * 1024) throw new Error('DZ23 staged proposals exceed the app transfer limit')
        let baseContent: string | undefined
        if (change.baseContent !== undefined) {
          if (typeof change.baseContent !== 'string' || createHash('sha256').update(change.baseContent, 'utf8').digest('hex') !== change.baseSha256) {
            throw new Error('DZ23 returned a staged proposal with an invalid baseline')
          }
          const baseBytes = Buffer.byteLength(change.baseContent, 'utf8')
          proposalBytes += baseBytes
          if (baseBytes > 256 * 1024 || proposalBytes > 2 * 1024 * 1024) throw new Error('DZ23 staged proposal baselines exceed the app transfer limit')
          baseContent = change.baseContent
        }
        return {path: change.path, baseSha256: change.baseSha256, stagedSha256: change.stagedSha256,
          ...(baseContent !== undefined ? {baseContent} : {}), content: change.content}
      })
      return {task_id: proposal.task_id, title: proposal.title, changes}
    })
    const counts = state.counts && typeof state.counts === 'object' && !Array.isArray(state.counts)
      ? state.counts as Record<string, unknown> : {}
    const count = (key: string) => Number.isSafeInteger(counts[key]) && (counts[key] as number) >= 0
      ? Math.min(counts[key] as number, 1_000_000) : 0
    const usageValue = state.usage && typeof state.usage === 'object' && !Array.isArray(state.usage) ? state.usage as Record<string, unknown> : null
    const usageCount = (key: string) => usageValue && Number.isSafeInteger(usageValue[key]) && (usageValue[key] as number) >= 0
      ? Math.min(usageValue[key] as number, Number.MAX_SAFE_INTEGER) : 0
    const usage = usageValue ? {calls: usageCount('calls'), failed_calls: usageCount('failed_calls'), input_tokens: usageCount('input_tokens'),
      output_tokens: usageCount('output_tokens'), total_tokens: usageCount('total_tokens'),
      cost_usd: typeof usageValue.cost_usd === 'number' && Number.isFinite(usageValue.cost_usd) && usageValue.cost_usd >= 0 ? usageValue.cost_usd : null,
      unknown_cost_calls: usageCount('unknown_cost_calls')} : null
    const reservations: Record<string, unknown>[] = []
    let reservationTotal: number | undefined
    for (let offset = 0; reservationTotal === undefined || offset < reservationTotal; offset += 200) {
      if (offset >= 20_000) throw new Error('DZ23 active reservation inventory exceeds the safe status limit')
      const reservationResponse = await withTimeout(client.callTool({name: 'budget_reservations_list', arguments: {
        project_id: options.projectId, limit: 200, offset,
      }}), timeoutMs, 'DZ23 budget reservation request timed out')
      if (reservationResponse.isError) {
        const error = (reservationResponse.structuredContent as {error?: {code?: unknown; message?: unknown}} | undefined)?.error
        const code = typeof error?.code === 'string' ? error.code.slice(0, 80) : 'tool_error'
        const message = typeof error?.message === 'string' ? error.message.replace(/[\r\n\t]+/g, ' ').slice(0, 300) : 'Budget reservation request failed'
        throw new Error(`DZ23 budget reservation request failed (${code}): ${message}`)
      }
      const page = reservationResponse.structuredContent as {project_id?: unknown; total?: unknown; reservations?: unknown} | undefined
      if (page?.project_id !== options.projectId || !Number.isSafeInteger(page?.total) || (page.total as number) < 0 ||
        !Array.isArray(page.reservations) || page.reservations.length > 200 || (reservationTotal !== undefined && page.total !== reservationTotal)) {
        throw new Error('DZ23 returned an invalid or changing active reservation list')
      }
      reservationTotal = page.total as number
      const items = page.reservations.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
      if (items.length !== page.reservations.length) throw new Error('DZ23 returned an invalid active reservation')
      reservations.push(...items)
      if (page.reservations.length === 0 && offset < reservationTotal) throw new Error('DZ23 active reservation pagination ended early')
    }
    if (reservations.some(item => typeof item.mission_id !== 'string' ||
      typeof item.calls !== 'number' || !Number.isSafeInteger(item.calls) || item.calls < 0 || typeof item.tokens !== 'number' ||
      !Number.isSafeInteger(item.tokens) || item.tokens < 0 || typeof item.reserved_cost_usd !== 'number' ||
      !Number.isFinite(item.reserved_cost_usd) || item.reserved_cost_usd < 0)) throw new Error('DZ23 returned an invalid budget reservation')
    const missionReservations = reservations.filter(item => item.mission_id === options.missionId)
    const activeReservations = {count: missionReservations.length,
      calls: missionReservations.reduce((sum, item) => sum + (item.calls as number), 0),
      tokens: missionReservations.reduce((sum, item) => sum + (item.tokens as number), 0),
      reserved_cost_usd: missionReservations.reduce((sum, item) => sum + (item.reserved_cost_usd as number), 0)}
    return {
      project_id: options.projectId, mission_id: options.missionId, status: state.status.slice(0, 80),
      goal: typeof state.goal === 'string' ? state.goal.slice(0, 2_000) : '',
      next_action: typeof state.next_action === 'string' ? state.next_action.slice(0, 2_000) : '',
      ...(isBoundedIsoDate(state.updated_at) ? {updated_at: state.updated_at} : {}),
      ...(Number.isSafeInteger(state.sequence) ? {sequence: state.sequence as number} : {}),
      job_receipts: jobReceipts,
      job_receipts_truncated: state.job_receipts_truncated,
      proposal_digest: proposalData.proposal_digest,
      staged_proposals: stagedProposals,
      counts: {acceptance_criteria: count('acceptance_criteria'), completed_tasks: count('completed_tasks'),
        active_tasks: count('active_tasks'), blocked_tasks: count('blocked_tasks')},
      usage, active_reservations: activeReservations, provider_quota: 'not_reported',
    }
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
  }
}

/** Discard staged proposals through an MCP process restricted to proposal reads/discards, with no mission worker or provider adapter. */
export async function discardParallaxMissionProposals(options: {
  stateDir: string; projectId: string; missionId: string; expectedDigest: string
  env?: NodeJS.ProcessEnv; runtimeRoot?: string; timeoutMs?: number
}): Promise<{discarded: boolean; replayed: boolean; proposal_digest: string; files: string[]}> {
  const idPattern = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
  if (!DZ23_PROJECT_ID.test(options.projectId) || !idPattern.test(options.missionId)
      || !/^[a-f0-9]{64}$/.test(options.expectedDigest)) throw new TypeError('invalid staged proposal discard scope')
  if (!options.stateDir || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) {
    throw new TypeError('stateDir must be an absolute, non-root directory')
  }
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const transport = new StdioClientTransport({command: runtime.executable,
    args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--proposal-maintenance'], cwd: runtimeRoot,
    env: dz23RuntimeEnvironment(env, resolve(options.stateDir), runtime.runAsElectron), stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-proposal-maintenance', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 10_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 proposal maintenance connection timed out')
    const response = await withTimeout(client.callTool({name: 'mission_staged_proposals_discard', arguments: {
      project_id: options.projectId, mission_id: options.missionId, expected_digest: options.expectedDigest,
    }}), timeoutMs, 'DZ23 proposal discard request timed out')
    if (response.isError) {
      const result = response.structuredContent as {error?: {code?: unknown}} | undefined
      const code = typeof result?.error?.code === 'string' ? result.error.code.slice(0, 80) : 'tool_error'
      throw Object.assign(new Error(`DZ23 proposal discard failed (${code})`), {code})
    }
    const value = response.structuredContent as Record<string, unknown> | undefined
    if (value?.discarded !== true || typeof value.replayed !== 'boolean' || value.proposal_digest !== options.expectedDigest
        || !Array.isArray(value.files) || value.files.some(file => typeof file !== 'string' || file.length > 4096)) {
      throw new Error('DZ23 returned an invalid staged proposal discard receipt')
    }
    return {discarded: true, replayed: value.replayed, proposal_digest: options.expectedDigest, files: value.files as string[]}
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
  }
}

export interface Dz23PersistedMissionJobReceipt { project_id: string; mission_id: string; job_id: string; status: Dz23PersistedJobStatus; resumed_as?: string; idempotency_key_sha256?: string }

/** Read persisted job identifiers through the runtime's restricted read-only MCP surface. */
export async function readParallaxMissionJobReceipts(options: {
  stateDir: string; projectId: string; missionId: string; env?: NodeJS.ProcessEnv; runtimeRoot?: string; timeoutMs?: number
}): Promise<{missionFound: boolean; jobReceipts: Dz23PersistedMissionJobReceipt[]; historyTruncated: boolean}> {
  const validId = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
  if (typeof options.projectId !== 'string' || !DZ23_PROJECT_ID.test(options.projectId)) throw new TypeError('projectId must be a valid DZ23 project identifier')
  if (typeof options.missionId !== 'string' || !validId.test(options.missionId)) throw new TypeError('missionId must be a valid DZ23 mission identifier')
  if (!options.stateDir || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) {
    throw new TypeError('stateDir must be an absolute, non-root directory')
  }
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const transport = new StdioClientTransport({command: runtime.executable, args: [resolve(runtimeRoot, 'src/index.js'), '--stdio', '--read-only'],
    cwd: runtimeRoot, env: dz23RuntimeEnvironment(env, resolve(options.stateDir), runtime.runAsElectron), stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-mission-reconciler', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 10_000
  try {
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 read-only reconciliation connection timed out')
    const response = await withTimeout(client.callTool({name: 'mission_status', arguments: {
      project_id: options.projectId, mission_id: options.missionId, events_limit: 1, include_outputs: false,
    }}), timeoutMs, 'DZ23 read-only reconciliation request timed out')
    if (response.isError) throw new Error('DZ23 read-only reconciliation request failed')
    const data = response.structuredContent as {state?: unknown} | undefined
    if (data?.state === null) return {missionFound: false, jobReceipts: [], historyTruncated: false}
    if (!data?.state || typeof data.state !== 'object' || Array.isArray(data.state)) throw new Error('DZ23 returned invalid reconciliation state')
    const state = data.state as Record<string, unknown>
    if (state.project_id !== options.projectId || state.mission_id !== options.missionId || !Array.isArray(state.job_receipts)
        || state.job_receipts.length > 33 || typeof state.job_receipts_truncated !== 'boolean') throw new Error('DZ23 returned reconciliation state outside the requested scope')
    const jobReceipts = state.job_receipts.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('DZ23 returned invalid job receipt')
      const receipt = item as Record<string, unknown>
      if (receipt.project_id !== options.projectId || receipt.mission_id !== options.missionId
          || typeof receipt.job_id !== 'string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.job_id)
          || typeof receipt.status !== 'string' || !DZ23_JOB_STATUSES.has(receipt.status)) throw new Error('DZ23 returned invalid job receipt')
      if (receipt.idempotency_key_sha256 !== undefined && (typeof receipt.idempotency_key_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.idempotency_key_sha256))) {
        throw new Error('DZ23 returned invalid idempotency receipt digest')
      }
      if (receipt.resumed_as !== undefined && (typeof receipt.resumed_as !== 'string' || !/^job-[0-9a-f-]{36}$/i.test(receipt.resumed_as))) {
        throw new Error('DZ23 returned invalid resumed job reference')
      }
      return {project_id: options.projectId, mission_id: options.missionId, job_id: receipt.job_id, status: receipt.status as Dz23PersistedJobStatus,
        ...(typeof receipt.resumed_as === 'string' ? {resumed_as: receipt.resumed_as} : {}),
        ...(typeof receipt.idempotency_key_sha256 === 'string' ? {idempotency_key_sha256: receipt.idempotency_key_sha256} : {})}
    })
    if (new Set(jobReceipts.map(receipt => receipt.job_id)).size !== jobReceipts.length) throw new Error('DZ23 returned duplicate job receipts')
    return {missionFound: true, jobReceipts, historyTruncated: state.job_receipts_truncated}
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
  }
}

export interface Dz23ModelVerificationResult {
  provider: string; model: string; verifiedAt: string; latencyMs: number; estimatedCostUsd: number | null; expectedReply: boolean
}

/** Run one user-confirmed verification through DZ23's durable budget gate and the per-call local broker. */
export async function verifyParallaxModel(options: {
  stateDir: string; providerId: string; model: string; gateway: LocalProviderGateway
  prices: Dz23ProviderVerificationBudget; env?: NodeJS.ProcessEnv; runtimeRoot?: string; timeoutMs?: number; maxOutputTokens?: number; signal?:AbortSignal
}): Promise<Dz23ModelVerificationResult> {
  if (!options.stateDir || !isAbsolute(options.stateDir) || resolve(options.stateDir) === parse(resolve(options.stateDir)).root) {
    throw new TypeError('stateDir must be an absolute, non-root directory')
  }
  if (options.prices.providerId !== options.providerId || options.prices.model !== options.model) {
    throw new TypeError('verification price target must match the selected provider and model')
  }
  if (options.gateway.routes.length !== 1 || options.gateway.routes[0].providerId !== options.providerId
      || options.gateway.routes[0].models.length !== 1 || options.gateway.routes[0].models[0] !== options.model) {
    throw new TypeError('provider gateway must be scoped to exactly the selected model')
  }
  const env = options.env ?? process.env
  const runtime = await resolveDz23Node(env)
  if (!runtime) throw new Error('DZ23 requires Node.js 22.13+ with a working node:sqlite module')
  const runtimeRoot = resolve(options.runtimeRoot ?? defaultDz23RuntimeRoot())
  const runtimeEnv = dz23RuntimeEnvironment(env, resolve(options.stateDir), runtime.runAsElectron, options.gateway, options.prices)
  const transport = new StdioClientTransport({command: runtime.executable, args: [resolve(runtimeRoot, 'src/index.js'), '--stdio'],
    cwd: runtimeRoot, env: runtimeEnv, stderr: 'pipe'})
  const client = new Client({name: 'parallax-dz23-provider-verification', version: '0.4.6'}, {capabilities: {}})
  const timeoutMs = options.timeoutMs ?? 25_000
  const maxOutputTokens = options.maxOutputTokens ?? 128
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 60_000
      || !Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 512) {
    throw new RangeError('Provider verification timeout or output cap is invalid')
  }
  try {
    options.signal?.throwIfAborted()
    await withTimeout(client.connect(transport), timeoutMs, 'DZ23 provider verification connection timed out')
    options.signal?.throwIfAborted()
    const response = await withTimeout(client.callTool({name: 'verify_model', arguments: {
      target: `${options.providerId}:${options.model}`, confirm_billable: true, timeout_ms: timeoutMs, max_output_tokens: maxOutputTokens,
    }}, undefined, {signal:options.signal}), timeoutMs, 'DZ23 provider verification timed out')
    if (response.isError) {
      const rejection = response.structuredContent as {error?: {code?: unknown}} | undefined
      const code = typeof rejection?.error?.code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(rejection.error.code)
        ? rejection.error.code : 'unknown_policy_error'
      throw Object.assign(new Error(`DZ23 budget or provider policy rejected model verification (${code})`), {code})
    }
    const data = response.structuredContent as Record<string, unknown> | undefined
    if (!data || data.ok !== true || data.inference_verified !== true || data.provider !== options.providerId || data.model !== options.model
        || !isBoundedIsoDate(data.verified_at) || typeof data.latency_ms !== 'number' || !Number.isFinite(data.latency_ms) || data.latency_ms < 0) {
      throw new Error('DZ23 did not verify the selected model')
    }
    const usage = data.usage && typeof data.usage === 'object' && !Array.isArray(data.usage) ? data.usage as Record<string, unknown> : {}
    const cost = usage.estimated_cost_usd
    return {provider: options.providerId, model: options.model, verifiedAt: data.verified_at, latencyMs: data.latency_ms,
      estimatedCostUsd: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null, expectedReply: data.expected_reply === true}
  } finally {
    await closeRuntimeProcess(transport, () => client.close())
  }
}
