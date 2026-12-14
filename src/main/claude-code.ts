// Bridge to the user's own Claude Code binary.
//
// The Claude Code terms forbid an app from offering the Claude.ai login itself
// or holding/intermediating tokens, and allow the user to sign in to the
// unmodified binary with their own subscription. So Parallax never reads
// ~/.claude/.credentials.json: it only runs the installed CLI and reads what the
// CLI reports about itself.
//
// Electron-free on purpose: the argument builder and the stream parser are
// unit-tested without spawning anything.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { ClaudeCodeEvent, ClaudeCodeStatus, ClaudeCodeTurn } from '../shared/bridge'
import { createRedactingEmitter, sanitizeExternal } from '../shared/redact'

export interface ClaudeDetection {
  /** Absolute path to the executable we spawn (never a shell). */
  path: string
  /** How it was found, for the UI. */
  via: 'env' | 'npm-global' | 'path'
}

export type ClaudeTurn = ClaudeCodeTurn
export type ClaudeEvent = ClaudeCodeEvent

const isWindows = process.platform === 'win32'
/** A single seat turn that produces nothing in this window is treated as stuck. */
const TURN_TIMEOUT_MS = 240_000

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** npm prints its global prefix here; the package ships a native binary. */
function npmGlobalCandidate(env: NodeJS.ProcessEnv): string | null {
  const appData = env.APPDATA
  const prefixes = [appData ? join(appData, 'npm') : null, env.npm_config_prefix ?? null].filter(Boolean) as string[]
  for (const prefix of prefixes) {
    const exe = join(prefix, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', isWindows ? 'claude.exe' : 'claude')
    if (isFile(exe)) return exe
  }
  return null
}

function pathCandidates(env: NodeJS.ProcessEnv): string[] {
  const dirs = (env.PATH ?? '').split(delimiter).filter(Boolean)
  const names = isWindows ? ['claude.exe', 'claude.cmd', 'claude'] : ['claude']
  const found: string[] = []
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = join(dir, name)
      if (isFile(candidate)) found.push(candidate)
    }
  }
  return found
}

/**
 * A `.cmd` shim on Windows points at the real executable; follow that reference
 * instead of running a shell.
 */
function followShim(shim: string): string | null {
  if (!isWindows) return null
  try {
    const text = readFileSync(shim, 'utf8')
    const match = /"([^"]*claude\.exe)"/i.exec(text)
    if (match && isFile(match[1])) return match[1]
    if (text.trim().endsWith('.exe')) return null
  } catch {
    return null
  }
  return null
}

/** Finds the Claude Code executable without invoking a shell. */
export function resolveClaude(env: NodeJS.ProcessEnv = process.env): ClaudeDetection | null {
  const explicit = env.PARALLAX_CLAUDE_PATH?.trim()
  if (explicit && isFile(explicit)) return { path: explicit, via: 'env' }

  const npm = npmGlobalCandidate(env)
  if (npm) return { path: npm, via: 'npm-global' }

  for (const candidate of pathCandidates(env)) {
    if (candidate.toLowerCase().endsWith('.exe')) return { path: candidate, via: 'path' }
    const followed = followShim(candidate)
    if (followed) return { path: followed, via: 'path' }
  }
  return null
}

/**
 * Arguments for one seat turn. Kept as an exported pure function so the tests
 * can assert the contract: no shell, tools off, MCP off, no session on disk.
 */
export function buildTurnArgs(turn: ClaudeTurn): string[] {
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--verbose',
    // No user hooks, plugins, skills or CLAUDE.md: the debate (and any attached
    // project digest) must not reach shell hooks installed for other tools.
    '--safe-mode',
    // No built-in tools: the debate is text only.
    '--tools',
    '',
    // Ignore the user's MCP servers so a seat cannot act on the machine.
    '--strict-mcp-config',
    // Do not write sessions into the user's Claude history.
    '--no-session-persistence',
    '--system-prompt',
    turn.systemPrompt,
  ]
  if (turn.model) args.push('--model', turn.model)
  return args
}

/** The transcript goes in on stdin as plain text, one labelled turn per block. */
export function buildStdin(turn: ClaudeTurn): string {
  return turn.messages
    .map((message) => (message.role === 'assistant' ? `[${turn.seat}]: ${message.content}` : `[Usuário]: ${message.content}`))
    .join('\n\n')
}

/** Parses one NDJSON line of `--output-format stream-json`. */
export function parseClaudeLine(line: string): ClaudeEvent[] {
  const trimmed = line.trim()
  if (!trimmed) return []
  let json: Record<string, unknown>
  try {
    json = JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    return []
  }
  const type = json.type
  if (type === 'system' && json.subtype === 'init') {
    // Only a known-safe subset reaches the renderer: the session id and any
    // unexpected field could carry a credential from a hostile CLI.
    const source = typeof json.apiKeySource === 'string' ? json.apiKeySource : undefined
    const apiKeySource = source && /^(NONE|ANTHROPIC_API_KEY|CLAUDE_CODE_OAUTH_TOKEN|API_KEY)$/.test(source) ? source : source ? 'OTHER' : undefined
    return [
      {
        type: 'init',
        model: typeof json.model === 'string' ? sanitizeExternal(json.model, 60) : undefined,
        apiKeySource,
      },
    ]
  }
  if (type === 'stream_event') {
    const event = json.event as Record<string, unknown> | undefined
    if (!event) return []
    if (event.type === 'content_block_delta') {
      const delta = event.delta as Record<string, unknown> | undefined
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') return [{ type: 'delta', text: delta.text }]
      if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return [{ type: 'reasoning', text: delta.thinking }]
      }
    }
    return []
  }
  if (type === 'result') {
    const usage = json.usage as Record<string, unknown> | undefined
    const events: ClaudeEvent[] = []
    if (usage) {
      events.push({
        type: 'usage',
        input: typeof usage.input_tokens === 'number' ? usage.input_tokens : undefined,
        output: typeof usage.output_tokens === 'number' ? usage.output_tokens : undefined,
      })
    }
    if (json.is_error) {
      // Route it through the same mapping as stderr so "Not logged in" and
      // rate limits arrive in Portuguese instead of raw provider text.
      const raw = typeof json.result === 'string' ? json.result : ''
      const message = raw ? describeClaudeFailure(raw, null) : 'O Claude Code retornou um erro.'
      events.push({ type: 'error', message })
      return events
    }
    events.push({ type: 'done', stopReason: typeof json.stop_reason === 'string' ? json.stop_reason : undefined })
    return events
  }
  return []
}

/** Maps the CLI's failure modes to messages the UI can act on. */
export function describeClaudeFailure(stderr: string, code: number | null): string {
  const text = stderr.toLowerCase()
  if (text.includes('takes precedence over your claude.ai login') || text.includes('connectors are disabled because anthropic_api_key')) {
    return 'O Claude Code está usando uma chave de API que tem precedência sobre o login. Remova ANTHROPIC_API_KEY do ~/.claude/settings.json e rode `claude auth login` para usar a assinatura.'
  }
  if (text.includes('not logged in') || text.includes('please run /login') || text.includes('unauthorized')) {
    return 'O Claude Code não está logado. Rode `claude` num terminal e use /login.'
  }
  if (text.includes('usage limit') || text.includes('rate limit') || text.includes('quota')) {
    return 'Limite do seu plano Claude atingido. Tente de novo mais tarde.'
  }
  if (text.includes('model') && (text.includes('not found') || text.includes('unavailable'))) {
    return 'Este modelo não está disponível para a sua assinatura.'
  }
  // stderr is third-party text: redact before it reaches the UI.
  const trimmed = sanitizeExternal(stderr.trim().split('\n').slice(-3).join(' '))
  return trimmed || `O Claude Code falhou (código ${code ?? 'desconhecido'}).`
}

/** Runs the CLI once per turn, streaming normalized events. */
export class ClaudeCode {
  private readonly runs = new Map<string, ChildProcessWithoutNullStreams>()

  constructor(private readonly detection: () => ClaudeDetection | null = () => resolveClaude()) {}

  detect(): ClaudeDetection | null {
    return this.detection()
  }

  async status(): Promise<ClaudeCodeStatus> {
    const found = this.detection()
    if (!found) return { installed: false, loggedIn: false, error: 'Claude Code não encontrado nesta máquina.' }
    const version = await this.readVersion(found.path)
    const auth = await this.readAuth(found.path)
    return {
      installed: true,
      path: found.path,
      version: version ?? undefined,
      loggedIn: auth.loggedIn,
      authMethod: auth.authMethod,
      apiKeySource: auth.apiKeySource,
      error: auth.error,
    }
  }

  private runOnce(path: string, args: string[], timeoutMs = 20_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = spawn(path, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let stdout = ''
      let stderr = ''
      const timer = setTimeout(() => child.kill(), timeoutMs)
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8')
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        resolve({ code: null, stdout, stderr: String(err.message) })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        resolve({ code, stdout, stderr })
      })
    })
  }

  private async readVersion(path: string): Promise<string | undefined> {
    const result = await this.runOnce(path, ['--version'])
    const match = /(\d+\.\d+\.\d+)/.exec(result.stdout)
    return match?.[1]
  }

  private async readAuth(path: string): Promise<{ loggedIn: boolean; authMethod?: string; apiKeySource?: string; error?: string }> {
    const result = await this.runOnce(path, ['auth', 'status'])
    if (result.code !== 0) {
      return { loggedIn: false, error: describeClaudeFailure(result.stderr, result.code) }
    }
    try {
      const parsed = JSON.parse(result.stdout) as Record<string, unknown>
      return {
        loggedIn: parsed.loggedIn === true,
        authMethod: typeof parsed.authMethod === 'string' ? sanitizeExternal(parsed.authMethod, 40) : undefined,
        apiKeySource: typeof parsed.apiKeySource === 'string' ? sanitizeExternal(parsed.apiKeySource, 60) : undefined,
      }
    } catch {
      return { loggedIn: false, error: 'Não foi possível ler o estado de login do Claude Code.' }
    }
  }

  /**
   * One turn: the CLI is spawned with tools disabled in an empty temporary
   * directory, so no project instructions or CLAUDE.md leak into the debate.
   */
  async stream(id: string, turn: ClaudeTurn, onEvent: (event: ClaudeEvent) => void): Promise<void> {
    const found = this.detection()
    if (!found) {
      onEvent({ type: 'error', message: 'Claude Code não encontrado nesta máquina.' })
      return
    }
    const cwd = await mkdtemp(join(tmpdir(), 'parallax-claude-'))
    const child = spawn(found.path, buildTurnArgs(turn), {
      cwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    this.runs.set(id, child)

    let stderr = ''
    let buffer = ''
    let sawError = false
    let timedOut = false

    const watchdog = setTimeout(() => {
      timedOut = true
      onEvent({ type: 'error', message: describeClaudeFailure(stderr, null) })
      this.cancel(id)
    }, TURN_TIMEOUT_MS)

    // Text streams through the redactor with a held tail, so a credential split
    // between two chunks is still seen whole; flush before the terminal event.
    const deltaOut = createRedactingEmitter((text) => onEvent({ type: 'delta', text }))
    const reasoningOut = createRedactingEmitter((text) => onEvent({ type: 'reasoning', text }))
    const emitEvent = (event: ClaudeEvent) => {
      if (event.type === 'delta') deltaOut.push(event.text)
      else if (event.type === 'reasoning') reasoningOut.push(event.text)
      else {
        deltaOut.flush()
        reasoningOut.flush()
        onEvent(event)
      }
    }

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        for (const event of parseClaudeLine(line)) {
          if (event.type === 'error') sawError = true
          emitEvent(event)
        }
        index = buffer.indexOf('\n')
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })

    child.on('error', (err) => {
      clearTimeout(watchdog)
      sawError = true
      onEvent({ type: 'error', message: String(err.message) })
    })

    await new Promise<void>((resolve) => {
    child.on('close', (code) => {
        clearTimeout(watchdog)
        if (buffer.trim()) {
          for (const event of parseClaudeLine(buffer)) {
            if (event.type === 'error') sawError = true
            emitEvent(event)
          }
        }
        deltaOut.flush()
        reasoningOut.flush()
        if (code !== 0 && !sawError && !timedOut) onEvent({ type: 'error', message: describeClaudeFailure(stderr, code) })
        resolve()
      })
      child.stdin.end(buildStdin(turn))
    })

    this.runs.delete(id)
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined)
  }

  cancel(id: string): void {
    const child = this.runs.get(id)
    if (!child) return
    // The CLI may spawn helpers; kill the tree, not just the first pid.
    if (isWindows && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      child.kill('SIGTERM')
    }
    this.runs.delete(id)
  }

  cancelAll(): void {
    for (const id of Array.from(this.runs.keys())) {
      this.cancel(id)
    }
  }
}
