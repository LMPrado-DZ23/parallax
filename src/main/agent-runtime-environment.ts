import path from 'node:path'

const ROUTING_ENV_KEYS = [
  'DZ23_ROUTING_POLICY',
  'DZ23_ADAPTIVE_ROUTING',
  'DZ23_INFERENCE_CAPABILITIES',
  'DZ23_ESCALATION_TARGET',
  'DZ23_ESCALATION_TASK_TYPES',
  'DZ23_ESCALATION_CAPABILITIES',
  'DZ23_PRICES',
  'DZ23_MAX_MISSION_COST_USD',
  'DZ23_MAX_PROJECT_COST_USD',
  'DZ23_MAX_DAILY_COST_USD',
  'DZ23_MAX_CALL_COST_USD',
] as const
const MAX_ROUTING_ENV_VALUE_BYTES = 64 * 1024

export type AgentRuntimeRoutingEnvironment = Partial<Record<(typeof ROUTING_ENV_KEYS)[number], string | undefined>>

export type AgentRuntimeSandboxEnvironment = Partial<Record<
  | 'DZ23_SANDBOX_ENABLED'
  | 'DZ23_SANDBOX_COMMANDS'
  | 'DZ23_SANDBOX_MODE'
  | 'DZ23_SANDBOX_IMAGE'
  | 'DZ23_SANDBOX_TIMEOUT_MS'
  | 'DZ23_SANDBOX_MAX_OUTPUT_CHARS'
  | 'DZ23_SANDBOX_MAX_STAGING_BYTES', string | undefined
>>
const SANDBOX_KEYS = ['DZ23_SANDBOX_ENABLED', 'DZ23_SANDBOX_COMMANDS', 'DZ23_SANDBOX_MODE', 'DZ23_SANDBOX_IMAGE', 'DZ23_SANDBOX_TIMEOUT_MS', 'DZ23_SANDBOX_MAX_OUTPUT_CHARS', 'DZ23_SANDBOX_MAX_STAGING_BYTES'] as const
const SANDBOX_LIMITS: Record<string, readonly [number, number]> = {
  DZ23_SANDBOX_TIMEOUT_MS: [5_000, 1_800_000],
  DZ23_SANDBOX_MAX_OUTPUT_CHARS: [1_024, 1_048_576],
  DZ23_SANDBOX_MAX_STAGING_BYTES: [67_108_864, 805_306_368],
}

function isWindowsAbsolute(value: string): boolean {
  return path.win32.isAbsolute(value) && !path.posix.isAbsolute(value)
}

function resolvedWorkspaceRoot(root: string): string {
  return isWindowsAbsolute(root) ? path.win32.normalize(root) : path.resolve(root)
}

function validatedSandbox(source: AgentRuntimeSandboxEnvironment): Record<string, string> {
  const result: Record<string, string> = {}
  for (const key of SANDBOX_KEYS) {
    const value = source[key]
    if (value === undefined) continue
    const maxBytes=key==='DZ23_SANDBOX_COMMANDS'?12_000:key==='DZ23_SANDBOX_IMAGE'?256:128
    if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > maxBytes) throw new TypeError(`${key} has invalid or oversized value`)
    if (key === 'DZ23_SANDBOX_ENABLED' && value !== 'true' && value !== 'false') throw new TypeError(`${key} must be true or false`)
    if (key === 'DZ23_SANDBOX_MODE' && !['process', 'docker'].includes(value)) throw new TypeError(`${key} has invalid mode`)
    if (key === 'DZ23_SANDBOX_COMMANDS') {
      const commands=value.split(';;').map(command=>command.trim())
      if (!value||commands.length>20||commands.some(command=>!command||command.length>500||/[\0\r\n]/.test(command))) throw new TypeError(`${key} has invalid command list`)
    }
    if (key === 'DZ23_SANDBOX_IMAGE' && !/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,255}$/.test(value)) throw new TypeError(`${key} has invalid image`)
    const range = SANDBOX_LIMITS[key]
    if (range && (!/^[0-9]{1,10}$/.test(value) || Number(value) < range[0] || Number(value) > range[1])) throw new TypeError(`${key} is outside allowed limits`)
    result[key] = value
  }
  if (result.DZ23_SANDBOX_ENABLED === 'true' && (!result.DZ23_SANDBOX_MODE || !result.DZ23_SANDBOX_COMMANDS)) throw new TypeError('enabled sandbox requires mode and commands')
  return result
}

/** Build the desktop runtime's narrow config environment; provider credentials never cross this boundary. */
export function createAgentRuntimeEnvironment(input: {
  userData: string
  workspaceRoots: readonly string[]
  rotation: readonly string[]
  routingEnvironment?: AgentRuntimeRoutingEnvironment
  sandboxEnvironment?: AgentRuntimeSandboxEnvironment
}): Record<string, string> {
  if (!input || typeof input.userData !== 'string' || !input.userData.trim() ||
      !Array.isArray(input.workspaceRoots) || !Array.isArray(input.rotation)) {
    throw new TypeError('invalid desktop agent runtime environment input')
  }
  const userDataPath = isWindowsAbsolute(input.userData) ? path.win32 : path
  const env: Record<string, string> = {
    DZ23_STATE_DIR: userDataPath.join(input.userData, 'parallax-agent-runtime'),
    DZ23_MEMORY_STORE: 'filesystem',
    DZ23_WORKSPACE_ROOTS: input.workspaceRoots.map(resolvedWorkspaceRoot).join(','),
    DZ23_ALLOW_PAID: 'false',
    DZ23_ROTATION: input.rotation.join(','),
  }
  const source = input.routingEnvironment ?? process.env
  for (const key of ROUTING_ENV_KEYS) {
    const value = source[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > MAX_ROUTING_ENV_VALUE_BYTES) {
      throw new TypeError(`${key} must be a string no larger than ${MAX_ROUTING_ENV_VALUE_BYTES} bytes`)
    }
    env[key] = value
  }
  Object.assign(env, validatedSandbox(input.sandboxEnvironment ?? {}))
  return env
}
