import { spawn, type ChildProcess } from 'node:child_process'
import { dirname, isAbsolute, parse, resolve } from 'node:path'
import type { NodeRuntime } from './dz23-runtime'

export interface AcpProfileVerificationResult { verified: boolean; cleanupConfirmed: boolean }
type SpawnProcess = typeof spawn

const MAX_PROFILE_BYTES = 256 * 1024
const MAX_STATUS_BYTES = 1024
const SAFE_ENV = /^(SYSTEMROOT|SYSTEMDRIVE|WINDIR|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i

function failClosed(cleanupConfirmed: boolean): AcpProfileVerificationResult {
  return {verified: false, cleanupConfirmed}
}

/**
 * Runs the packaged verifier with a minimal environment. It receives one profile
 * over stdin; the renderer never controls the executable, script, cwd, or env.
 */
export function createAcpProfileVerifierProcess(options: {
  scriptPath: string
  resolveNode: () => Promise<NodeRuntime | null>
  env?: NodeJS.ProcessEnv
  spawnProcess?: SpawnProcess
  timeoutMs?: number
}): (profile: unknown) => Promise<AcpProfileVerificationResult> {
  const {scriptPath, resolveNode, env = process.env, spawnProcess = spawn, timeoutMs = 45_000} = options
  if (!options || typeof scriptPath !== 'string' || !isAbsolute(scriptPath) || resolve(scriptPath) === parse(resolve(scriptPath)).root
      || typeof resolveNode !== 'function' || typeof spawnProcess !== 'function'
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000) {
    throw new TypeError('invalid ACP profile verifier process configuration')
  }
  const childEnv = Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] =>
    SAFE_ENV.test(entry[0]) && entry[1] !== undefined))

  return async (profile: unknown): Promise<AcpProfileVerificationResult> => {
    let payload: string
    try {
      payload = JSON.stringify(profile)
      if (typeof payload !== 'string' || Buffer.byteLength(payload) > MAX_PROFILE_BYTES) return failClosed(true)
    } catch { return failClosed(true) }

    let node: NodeRuntime | null
    try { node = await resolveNode() } catch { return failClosed(true) }
    if (!node || !isAbsolute(node.executable) || !isAbsolute(scriptPath)) return failClosed(true)

    return new Promise((resolveResult) => {
      let child: ChildProcess
      try {
        child = spawnProcess(node!.executable, [scriptPath], {
          cwd: dirname(scriptPath), env: {...childEnv, ...(node!.runAsElectron ? {ELECTRON_RUN_AS_NODE:'1'} : {})}, shell: false, windowsHide: true,
          stdio: ['pipe', 'pipe', 'ignore'],
        })
      } catch { resolveResult(failClosed(true)); return }

      let output = ''
      let settled = false
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        try { child.kill('SIGKILL') } catch { /* exit will remain unknown below */ }
        finish(failClosed(false))
      }, timeoutMs)
      const finish = (result: AcpProfileVerificationResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolveResult(result)
      }

      child.stdout?.setEncoding('utf8')
      child.stdout?.on('data', (chunk: string | Buffer) => {
        output += chunk.toString()
        if (Buffer.byteLength(output) > MAX_STATUS_BYTES) {
          try { child.kill('SIGKILL') } catch { /* closed/unknown */ }
          finish(failClosed(false))
        }
      })
      child.once('error', () => finish(failClosed(true)))
      child.once('close', (code, signal) => {
        if (timedOut || signal) { finish(failClosed(false)); return }
        let status: unknown
        try { status = JSON.parse(output) } catch { finish(failClosed(false)); return }
        if (!status || typeof status !== 'object' || Array.isArray(status)
            || Object.keys(status).some(key => key !== 'verified' && key !== 'cleanupConfirmed')) {
          finish(failClosed(false)); return
        }
        const result = status as AcpProfileVerificationResult
        if (typeof result.verified !== 'boolean' || typeof result.cleanupConfirmed !== 'boolean'
            || (result.verified && !result.cleanupConfirmed)
            || (result.verified ? code !== 0 : code === 0)) {
          finish(failClosed(false)); return
        }
        finish(result)
      })
      child.stdin?.on('error', () => {
        // The child may already have started Docker; without a final receipt its cleanup is unknown.
        try { child.kill('SIGKILL') } catch { /* closed/unknown */ }
        finish(failClosed(false))
      })
      child.stdin?.end(payload)
    })
  }
}
