// Resolves an absolute Node runtime without invoking a shell or inheriting
// provider credentials. Packaged Electron can supply its embedded Node process.
import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { delimiter, isAbsolute, join, parse, resolve } from 'node:path'
import { promisify } from 'node:util'
import { MISSION_TASK_TYPES, type MissionComplexity, type MissionTaskType } from '../shared/mission-task-types'

const execFileAsync = promisify(execFile)
const MIN_NODE_MAJOR = 22
const MIN_NODE_22_MINOR = 13
const runtimeProbeCache = new Map<string, {signature: string; version: string}>()

export interface NodeRuntime {
  executable: string
  version: string
  runAsElectron: boolean
}

export interface Dz23ProviderGatewayEnvironment {
  url: string
  token: string
  routes: Array<{providerId: string; origin: string; baseURL: string; paths: {GET: string[]; POST: string[]}; models: string[];
    auth: {providerId: string; header: string; source: 'key' | 'oauth' | 'chatgpt'; prefix?: string}}>
}
export interface Dz23ProviderVerificationBudget {
  providerId: string; model: string; inputPricePerMillionUsd: number; outputPricePerMillionUsd: number; dailyLimitUsd: number
}
export interface Dz23MissionBudget {
  targets: Array<{providerId: string; model: string; inputPricePerMillionUsd: number; outputPricePerMillionUsd: number;
    complexityByTaskType?: MissionComplexity}>
  dailyLimitUsd: number
  callLimitUsd: number
  routingMode?: 'manual' | 'adaptive'
}

export interface Dz23AcpMissionRuntimeConfig {
  projectId: string
  profiles: Array<Record<string, unknown>>
  taskProfiles: Record<string, string | string[]>
  routeDecisionSha256?: string
}

export interface Dz23LocalMissionControl {
  projectId: string
  missionId: string
  ownerCapability: string
}

function isFile(path: string): boolean {
  try { return isAbsolute(path) && statSync(path).isFile() } catch { return false }
}

function candidates(env: NodeJS.ProcessEnv): string[] {
  const explicit = env.PARALLAX_DZ23_NODE?.trim()
  const names = process.platform === 'win32' ? ['node.exe', 'node'] : ['node']
  const fromPath = (env.PATH ?? '').split(delimiter).filter(isAbsolute).flatMap((dir) => names.map((name) => join(dir, name)))
  const embeddedElectron = (process.versions as NodeJS.ProcessVersions & { electron?: string }).electron ? process.execPath : undefined
  return [...new Set([...(explicit && isAbsolute(explicit) ? [explicit] : []), ...(embeddedElectron ? [embeddedElectron] : []), ...fromPath])].filter(isFile)
}

function runtimeFileSignature(executable: string): string | null {
  try {
    const stat = statSync(executable)
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`
  } catch { return null }
}

export function supportedNodeVersion(text: string): string | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(text.trim())
  const major = Number(match?.[1])
  const minor = Number(match?.[2])
  if (!match || major < MIN_NODE_MAJOR || (major === MIN_NODE_MAJOR && minor < MIN_NODE_22_MINOR)) return null
  return `v${match[1]}.${match[2]}.${match[3]}`
}

/** Find an absolute Node runtime whose version and built-in SQLite capability meet the DZ23 contract. */
export async function resolveDz23Node(env: NodeJS.ProcessEnv = process.env): Promise<NodeRuntime | null> {
  for (const executable of candidates(env)) {
    const runAsElectron = Boolean((process.versions as NodeJS.ProcessVersions & { electron?: string }).electron && executable === process.execPath)
    const signature = runtimeFileSignature(executable)
    const cached = signature ? runtimeProbeCache.get(executable) : undefined
    if (signature && cached?.signature === signature) return {executable, version: cached.version, runAsElectron}
    if (cached) runtimeProbeCache.delete(executable)
    const runtimeEnv = dz23RuntimeEnvironment(env, '', runAsElectron)
    try {
      const { stdout } = await execFileAsync(executable, ['--version'], {
        timeout: 10_000, windowsHide: true, maxBuffer: 1024,
        env: runtimeEnv,
      })
      const version = supportedNodeVersion(stdout)
      if (!version) continue
      await execFileAsync(executable, ['--input-type=module', '-e',
        "import('node:sqlite').then(({DatabaseSync}) => { const db = new DatabaseSync(':memory:'); db.close() })"], {
        timeout: 10_000, windowsHide: true, maxBuffer: 1024, env: runtimeEnv,
      })
      const verifiedSignature = runtimeFileSignature(executable)
      if (verifiedSignature) {
        if (runtimeProbeCache.size >= 16) runtimeProbeCache.delete(runtimeProbeCache.keys().next().value!)
        runtimeProbeCache.set(executable, {signature: verifiedSignature, version})
      }
      return { executable, version, runAsElectron }
    } catch {
      // Skip broken candidates and runtimes that do not provide the SQLite builtin; never use a shell fallback.
    }
  }
  return null
}

/** Inherit the minimal OS environment needed to start local CLIs; drop provider API-key variables from the parent process. */
export function dz23RuntimeEnvironment(env: NodeJS.ProcessEnv, stateDir: string, runAsElectron = false,
  providerGateway?: Dz23ProviderGatewayEnvironment, verificationBudget?: Dz23ProviderVerificationBudget,
  missionBudget?: Dz23MissionBudget, workspaceRoots?: readonly string[], acpMission?: Dz23AcpMissionRuntimeConfig,
  localMissionControl?: Dz23LocalMissionControl): Record<string, string> {
  const allowed = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|OS|LANG|LC_[A-Z]+|TZ|XDG_[A-Z_]+)$/i
  const runtimeEnv: Record<string, string> = {
    ...Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => allowed.test(entry[0]) && entry[1] !== undefined)),
    DZ23_STATE_DIR: stateDir,
    ...(env.DZ23_MEMORY_STORE ? {DZ23_MEMORY_STORE: env.DZ23_MEMORY_STORE} : {}),
    ...(runAsElectron ? {ELECTRON_RUN_AS_NODE: '1'} : {}),
  }
  // Only non-secret routing declarations cross into the mission runtime. Provider
  // credentials remain behind the loopback gateway and paid access is still
  // determined exclusively by the separately validated mission budget.
  const routingKeys = ['DZ23_ROUTING_POLICY', 'DZ23_ADAPTIVE_ROUTING', 'DZ23_INFERENCE_CAPABILITIES',
    'DZ23_ESCALATION_TARGET', 'DZ23_ESCALATION_TASK_TYPES', 'DZ23_ESCALATION_CAPABILITIES'] as const
  let routingBytes = 0
  for (const key of routingKeys) {
    const value = env[key]
    if (value === undefined) continue
    if (typeof value !== 'string') throw new TypeError(`${key} must be a string`)
    routingBytes += Buffer.byteLength(value, 'utf8')
    if (routingBytes > 64 * 1024) throw new TypeError('DZ23 routing declarations exceed the session limit')
    runtimeEnv[key] = value
  }
  if (workspaceRoots !== undefined) {
    if (!Array.isArray(workspaceRoots) || workspaceRoots.length < 1 || workspaceRoots.length > 64
        || workspaceRoots.some(root => typeof root !== 'string' || !isAbsolute(root) || root.includes('\0') || resolve(root) === parse(resolve(root)).root)
        || new Set(workspaceRoots.map(root => process.platform === 'win32' ? resolve(root).toLocaleLowerCase('en-US') : resolve(root))).size !== workspaceRoots.length) {
      throw new TypeError('DZ23 workspace roots must be unique absolute non-root paths')
    }
    const normalized = workspaceRoots.map(root => resolve(root))
    if (Buffer.byteLength(JSON.stringify(normalized)) > 64 * 1024) throw new TypeError('DZ23 workspace roots exceed the session limit')
    runtimeEnv.DZ23_WORKSPACE_ROOTS_JSON = JSON.stringify(normalized)
  }
  if (acpMission !== undefined) {
    if (providerGateway || verificationBudget || missionBudget) throw new TypeError('ACP CLI missions cannot share provider API/OAuth gateway credentials')
    if (!acpMission || typeof acpMission !== 'object' || !/^parallax-[a-f0-9]{32}$/.test(acpMission.projectId)
        || !Array.isArray(acpMission.profiles) || acpMission.profiles.length < 2 || acpMission.profiles.length > 64
        || !acpMission.taskProfiles || typeof acpMission.taskProfiles !== 'object' || Array.isArray(acpMission.taskProfiles)
        || Object.getPrototypeOf(acpMission.taskProfiles) !== Object.prototype
        || Object.keys(acpMission.taskProfiles).length < 2 || Object.keys(acpMission.taskProfiles).length > 30
        || Object.values(acpMission.taskProfiles).some(value => typeof value !== 'string' && (!Array.isArray(value)
          || value.length !== 2 || value.some(id => typeof id !== 'string') || new Set(value).size !== value.length))
        || (acpMission.routeDecisionSha256 !== undefined && (typeof acpMission.routeDecisionSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(acpMission.routeDecisionSha256)))) {
      throw new TypeError('ACP mission profile catalog must be bounded and bound to a registered project')
    }
    if (Object.values(acpMission.taskProfiles).some(value => Array.isArray(value)) && !acpMission.routeDecisionSha256) {
      throw new TypeError('ACP fallback route requires a main-process decision fingerprint')
    }
    const catalog = JSON.stringify(acpMission.profiles)
    const taskProfiles = JSON.stringify(acpMission.taskProfiles)
    if (Buffer.byteLength(catalog) > 256 * 1024 || Buffer.byteLength(taskProfiles) > 16 * 1024) {
      throw new TypeError('ACP mission profile catalog exceeds its serialized size limit')
    }
    runtimeEnv.DZ23_ACP_PROJECT_ID = acpMission.projectId
    runtimeEnv.DZ23_ACP_PROFILE_CATALOG_JSON = catalog
    runtimeEnv.DZ23_ACP_TASK_PROFILES_JSON = taskProfiles
    if (acpMission.routeDecisionSha256) runtimeEnv.DZ23_ACP_ROUTE_DECISION_SHA256 = acpMission.routeDecisionSha256
  }
  if (localMissionControl !== undefined) {
    const id = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/
    if (!localMissionControl || typeof localMissionControl !== 'object' || !id.test(localMissionControl.projectId) ||
        !id.test(localMissionControl.missionId) || !/^[a-f0-9]{64}$/.test(localMissionControl.ownerCapability)) {
      throw new TypeError('DZ23 local mission control must be a bounded single-mission capability')
    }
    runtimeEnv.DZ23_PARALLAX_CONTROL_PROJECT_ID = localMissionControl.projectId
    runtimeEnv.DZ23_PARALLAX_CONTROL_MISSION_ID = localMissionControl.missionId
    runtimeEnv.DZ23_PARALLAX_CONTROL_CAPABILITY = localMissionControl.ownerCapability
  }
  if (providerGateway) {
    let url: URL
    try { url = new URL(providerGateway.url) } catch { throw new TypeError('DZ23 provider gateway URL is invalid') }
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.pathname !== '/v1/request'
        || url.username || url.password || url.search || url.hash || !/^[a-f0-9]{64}$/.test(providerGateway.token)
        || !Array.isArray(providerGateway.routes) || providerGateway.routes.length < 1 || providerGateway.routes.length > 64) {
      throw new TypeError('DZ23 provider gateway session is invalid')
    }
    const origins = new Set<string>()
    for (const route of providerGateway.routes) {
      if (!route || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(route.providerId) || !route.auth
          || route.auth.providerId !== route.providerId || !['key', 'oauth', 'chatgpt'].includes(route.auth.source)
          || typeof route.auth.header !== 'string' || !['authorization', 'x-api-key', 'anthropic-api-key'].includes(route.auth.header.toLowerCase())
          || (route.auth.source === 'key' && (typeof (route.auth.prefix ?? '') !== 'string' || (route.auth.prefix ?? '').length > 32 || /[\r\n]/.test(route.auth.prefix ?? '')))
          || (route.auth.source !== 'key' && route.auth.header.toLowerCase() !== 'authorization')
          || !route.paths || !Array.isArray(route.paths.GET) || !Array.isArray(route.paths.POST) || !Array.isArray(route.models) || route.models.length < 1) {
        throw new TypeError('DZ23 provider gateway route is invalid')
      }
      let origin: URL
      try { origin = new URL(route.origin) } catch { throw new TypeError('DZ23 provider gateway origin is invalid') }
      if (origin.protocol !== 'https:' || origin.origin !== route.origin || origins.has(origin.origin)) throw new TypeError('DZ23 provider gateway origins must be unique HTTPS origins')
      let base: URL
      try { base = new URL(route.baseURL) } catch { throw new TypeError('DZ23 provider gateway base URL is invalid') }
      if (base.protocol !== 'https:' || base.origin !== origin.origin || base.username || base.password || base.search || base.hash
          || base.href.replace(/\/+$/, '') !== route.baseURL.replace(/\/+$/, '')) throw new TypeError('DZ23 provider gateway base URL is invalid')
      origins.add(origin.origin)
    }
    const routes = JSON.stringify(providerGateway.routes)
    if (Buffer.byteLength(routes) > 64 * 1024) throw new TypeError('DZ23 provider gateway routes exceed the session limit')
    runtimeEnv.DZ23_PROVIDER_GATEWAY_URL = url.href
    runtimeEnv.DZ23_PROVIDER_GATEWAY_TOKEN = providerGateway.token
    runtimeEnv.DZ23_PROVIDER_GATEWAY_ROUTES = routes
  }
  if (verificationBudget) {
    if (missionBudget) throw new TypeError('DZ23 runtime cannot combine system verification and mission budgets')
    const route = providerGateway?.routes.find(candidate => candidate.providerId === verificationBudget.providerId
      && candidate.models.length === 1 && candidate.models[0] === verificationBudget.model)
    const prices = [verificationBudget.inputPricePerMillionUsd, verificationBudget.outputPricePerMillionUsd]
    if (!route || !prices.every(price => Number.isFinite(price) && price >= 0 && price <= 1_000_000)
        || !Number.isFinite(verificationBudget.dailyLimitUsd) || verificationBudget.dailyLimitUsd <= 0 || verificationBudget.dailyLimitUsd > 0.10) {
      throw new TypeError('DZ23 verification budget must match one gateway model and stay within the $0.10 daily ceiling')
    }
    runtimeEnv.DZ23_ROTATION = `${verificationBudget.providerId}:${verificationBudget.model}`
    runtimeEnv.DZ23_ALLOW_PAID = 'true'
    runtimeEnv.DZ23_COST_POLICY = 'deny_unknown_cost'
    runtimeEnv.DZ23_MAX_DAILY_COST_USD = String(verificationBudget.dailyLimitUsd)
    runtimeEnv.DZ23_MAX_CALL_COST_USD = String(verificationBudget.dailyLimitUsd)
    runtimeEnv.DZ23_PRICES = JSON.stringify({[`${verificationBudget.providerId}:${verificationBudget.model}`]: {
      input_per_million_usd: verificationBudget.inputPricePerMillionUsd,
      output_per_million_usd: verificationBudget.outputPricePerMillionUsd,
    }})
  }
  if (missionBudget) {
    if (verificationBudget) throw new TypeError('DZ23 runtime cannot combine system verification and mission budgets')
    const allowedTargets = new Set((providerGateway?.routes ?? []).flatMap(route => route.models.map(model => `${route.providerId}:${model}`)))
    const targets = missionBudget.targets
    if (!Array.isArray(targets) || targets.length < 2 || targets.length > 7
        || !Number.isFinite(missionBudget.dailyLimitUsd) || missionBudget.dailyLimitUsd <= 0 || missionBudget.dailyLimitUsd > 0.10
        || !Number.isFinite(missionBudget.callLimitUsd) || missionBudget.callLimitUsd <= 0 || missionBudget.callLimitUsd > missionBudget.dailyLimitUsd) {
      throw new TypeError('DZ23 mission budget must contain 2-7 targets and stay within the $0.10 daily ceiling')
    }
    const prices: Record<string, {input_per_million_usd: number; output_per_million_usd: number}> = Object.create(null)
    const selectedTargets = new Set<string>()
    const inferenceCapabilities: Record<string, MissionComplexity> = Object.create(null)
    for (const target of targets) {
      if (!target || typeof target.providerId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(target.providerId)
          || typeof target.model !== 'string' || !target.model.trim() || target.model.length > 256 || /[\r\n,\0]/.test(target.model)) {
        throw new TypeError('DZ23 mission budget target identity is invalid')
      }
      const identity = `${target.providerId}:${target.model}`
      const rates = [target.inputPricePerMillionUsd, target.outputPricePerMillionUsd]
      if (!allowedTargets.has(identity) || selectedTargets.has(identity)
          || !rates.every(price => Number.isFinite(price) && price >= 0 && price <= 1_000_000)) {
        throw new TypeError('DZ23 mission budget targets must be unique, priced, and match the authorized gateway exactly')
      }
      selectedTargets.add(identity)
      prices[identity] = {input_per_million_usd: target.inputPricePerMillionUsd, output_per_million_usd: target.outputPricePerMillionUsd}
      if (target.complexityByTaskType !== undefined) {
        if (!target.complexityByTaskType || typeof target.complexityByTaskType !== 'object' || Array.isArray(target.complexityByTaskType)
            || Object.keys(target.complexityByTaskType).some(key => !MISSION_TASK_TYPES.includes(key as MissionTaskType))) {
          throw new TypeError('DZ23 adaptive mission capabilities are invalid')
        }
        for (const taskType of MISSION_TASK_TYPES) {
          const levels = target.complexityByTaskType[taskType]
          if (levels !== undefined && (!Array.isArray(levels) || levels.length < 1 || levels.length > 4
              || levels.some(level => !Number.isInteger(level) || level < 1 || level > 4)
              || new Set(levels).size !== levels.length)) {
            throw new TypeError('DZ23 adaptive mission complexity levels are invalid')
          }
        }
        inferenceCapabilities[identity] = target.complexityByTaskType
      }
    }
    if (selectedTargets.size !== allowedTargets.size || [...allowedTargets].some(target => !selectedTargets.has(target))) {
      throw new TypeError('Every authorized mission gateway target must have an explicit price and budget entry')
    }
    runtimeEnv.DZ23_ROTATION = [...selectedTargets].join(',')
    runtimeEnv.DZ23_ALLOW_PAID = 'true'
    runtimeEnv.DZ23_COST_POLICY = 'deny_unknown_cost'
    runtimeEnv.DZ23_MAX_DAILY_COST_USD = String(missionBudget.dailyLimitUsd)
    runtimeEnv.DZ23_MAX_CALL_COST_USD = String(missionBudget.callLimitUsd)
    runtimeEnv.DZ23_PRICES = JSON.stringify(prices)
    if (missionBudget.routingMode === 'adaptive') {
      if (!targets.some(target => MISSION_TASK_TYPES.some(type => type !== 'review' && inferenceCapabilities[`${target.providerId}:${target.model}`]?.[type]?.length))
          || targets.filter(target => inferenceCapabilities[`${target.providerId}:${target.model}`]?.review?.length).length < 2) {
        throw new TypeError('DZ23 adaptive mission requires explicit worker and independent-review capability declarations')
      }
      runtimeEnv.DZ23_ADAPTIVE_ROUTING = 'true'
      runtimeEnv.DZ23_ROUTING_POLICY = 'free-first'
      runtimeEnv.DZ23_INFERENCE_CAPABILITIES = JSON.stringify(inferenceCapabilities)
      // This mission's owner consent covers the candidate pool and hard budget, but not an
      // unrelated escalation target inherited from the parent process environment.
      delete runtimeEnv.DZ23_ESCALATION_TARGET
      delete runtimeEnv.DZ23_ESCALATION_TASK_TYPES
      delete runtimeEnv.DZ23_ESCALATION_CAPABILITIES
    }
  }
  return runtimeEnv
}
