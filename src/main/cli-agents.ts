// Other AI CLIs installed on this machine (Gemini CLI, Codex, Qwen Code, …),
// used as debate seats the same way as Claude Code: Parallax runs the user's own
// unmodified binary, logged in through that vendor's own flow, and never reads
// any credential file.
//
// Every seat runs read-only: in an empty temporary directory, with the CLI's
// plan/read-only mode, tools and MCP servers off where the CLI allows it. A CLI
// without a proven read-only headless mode is listed as "not usable" with the
// reason instead of being run.
//
// The argument builders and stream parsers are pure and unit-tested; the flags
// were checked against the versions installed when this was written (see
// docs/cli-agents.md).
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import type { CliAgentEvent, CliAgentInfo, CliAgentTurn } from '../shared/bridge'
import { createRedactingEmitter, sanitizeExternal } from '../shared/redact'

const isWindows = process.platform === 'win32'
/** A seat that produces nothing in this window is treated as stuck. */
const TURN_TIMEOUT_MS = 300_000
/** Windows caps a whole command line at 32 767 characters; leave room for the rest. */
export const MAX_ARG_PROMPT = 24_000
const SCAN_TTL_MS = 60_000

/** What we spawn: the real executable plus any fixed leading arguments (a node script). */
export interface Launch {
  command: string
  prefix: string[]
}

export interface ParseState {
  /** Text already emitted, to drop the final full-message echo some CLIs send. */
  emitted: string
}

export interface CliDefinition {
  id: string
  name: string
  vendor: string
  /** Command names looked up on PATH. */
  binaries: string[]
  /** Who pays for the turns, shown on the card. */
  billing: string
  /** Shown when the CLI is installed but cannot be used as a seat. */
  unusableReason?: string
  /** Arguments that open the CLI's own login in a terminal ([] = interactive start). */
  loginArgs?: string[]
  /** How the transcript reaches the CLI. */
  input?: 'stdin' | 'arg' | 'file'
  /** Extra places to look besides PATH. */
  extraLaunch?: (env: NodeJS.ProcessEnv) => Launch | null
  buildArgs?: (turn: CliAgentTurn, ctx: { prompt: string; promptFile: string }) => string[]
  parse?: (line: string, state: ParseState) => CliAgentEvent[]
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

/** The whole turn as one text: instructions, transcript, and what to do now. */
export function buildPrompt(turn: CliAgentTurn): string {
  const transcript = turn.messages
    .map((m) => (m.role === 'assistant' ? `[${turn.seat}]: ${m.content}` : `[Usuário]: ${m.content}`))
    .join('\n\n')
  const parts: string[] = []
  if (turn.systemPrompt.trim()) parts.push(`# Instruções\n\n${turn.systemPrompt.trim()}`)
  parts.push(`# Conversa\n\n${transcript}`)
  parts.push(
    `# Sua vez\n\nResponda agora como ${turn.seat}, só com o texto da sua fala. Não use ferramentas, não leia nem altere arquivos e não execute comandos.`,
  )
  return parts.join('\n\n')
}

function modelArgs(turn: CliAgentTurn, flag: string): string[] {
  return turn.model && turn.model !== 'default' ? [flag, turn.model] : []
}

// ---------------------------------------------------------------------------
// Parsers (one NDJSON line in, normalized events out)
// ---------------------------------------------------------------------------

function parseJson(line: string): Record<string, unknown> | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    return JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    return null
  }
}

const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined)
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

function textOnce(text: string, state: ParseState): CliAgentEvent[] {
  if (!text) return []
  state.emitted += text
  return [{ type: 'delta', text }]
}

/** Gemini CLI `-o stream-json`. */
export function parseGemini(line: string, state: ParseState): CliAgentEvent[] {
  const json = parseJson(line)
  if (!json) return []
  if (json.type === 'init') return [{ type: 'init', model: sanitizeExternal(str(json.model) ?? '', 60) || undefined }]
  if (json.type === 'message' && json.role === 'assistant') return textOnce(str(json.content) ?? '', state)
  if (json.type === 'error') return [{ type: 'error', message: sanitizeExternal(str(json.message) ?? 'A CLI retornou um erro.') }]
  if (json.type === 'result') {
    const stats = json.stats as Record<string, unknown> | undefined
    const events: CliAgentEvent[] = []
    if (stats) events.push({ type: 'usage', input: num(stats.input_tokens), output: num(stats.output_tokens) })
    if (json.status === 'success') events.push({ type: 'done' })
    else {
      const error = json.error as Record<string, unknown> | undefined
      events.push({ type: 'error', message: sanitizeExternal(str(error?.message) ?? 'A CLI terminou com erro.') })
    }
    return events
  }
  return []
}

/**
 * The Claude-Code-like stream (Qwen Code, Grok, Cursor Agent): `system/init`,
 * `assistant` messages with content blocks, optional partial deltas, `result`.
 */
export function parseClaudeLike(line: string, state: ParseState): CliAgentEvent[] {
  const json = parseJson(line)
  if (!json) return []
  if (json.type === 'system' && json.subtype === 'init') {
    return [{ type: 'init', model: sanitizeExternal(str(json.model) ?? '', 60) || undefined }]
  }
  if (json.type === 'stream_event') {
    const event = json.event as Record<string, unknown> | undefined
    const delta = event?.delta as Record<string, unknown> | undefined
    if (event?.type === 'content_block_delta' && delta?.type === 'text_delta') return textOnce(str(delta.text) ?? '', state)
    if (event?.type === 'content_block_delta' && delta?.type === 'thinking_delta') {
      const text = str(delta.thinking)
      return text ? [{ type: 'reasoning', text }] : []
    }
    return []
  }
  if (json.type === 'thinking' && json.subtype === 'delta') {
    const text = str(json.text)
    return text ? [{ type: 'reasoning', text }] : []
  }
  if (json.type === 'assistant') {
    const message = json.message as Record<string, unknown> | undefined
    const content = Array.isArray(message?.content) ? (message.content as Array<Record<string, unknown>>) : []
    const events: CliAgentEvent[] = []
    for (const block of content) {
      if (block.type === 'text') {
        const text = str(block.text) ?? ''
        // Partial streams finish with the whole message again; skip that echo.
        if (text && state.emitted.endsWith(text)) continue
        events.push(...textOnce(text, state))
      } else if (block.type === 'thinking') {
        const text = str(block.thinking)
        if (text) events.push({ type: 'reasoning', text })
      }
    }
    return events
  }
  if (json.type === 'result') {
    const usage = json.usage as Record<string, unknown> | undefined
    const events: CliAgentEvent[] = []
    if (usage) {
      events.push({
        type: 'usage',
        input: num(usage.input_tokens) ?? num(usage.inputTokens),
        output: num(usage.output_tokens) ?? num(usage.outputTokens),
      })
    }
    if (json.is_error === true || (json.subtype !== undefined && json.subtype !== 'success')) {
      events.push({ type: 'error', message: sanitizeExternal(str(json.result) ?? 'A CLI terminou com erro.') })
    } else {
      // Some CLIs only put the answer in the result.
      if (!state.emitted) events.push(...textOnce(str(json.result) ?? '', state))
      events.push({ type: 'done' })
    }
    return events
  }
  return []
}

/** OpenAI Codex `exec --json`. */
export function parseCodex(line: string, state: ParseState): CliAgentEvent[] {
  const json = parseJson(line)
  if (!json) return []
  if (json.type === 'item.completed') {
    const item = json.item as Record<string, unknown> | undefined
    if (item?.type === 'agent_message') return textOnce(str(item.text) ?? '', state)
    if (item?.type === 'reasoning') {
      const text = str(item.text)
      return text ? [{ type: 'reasoning', text }] : []
    }
    // Non-fatal notices (e.g. skills budget) arrive as error items: ignore.
    return []
  }
  if (json.type === 'turn.completed') {
    const usage = json.usage as Record<string, unknown> | undefined
    return [{ type: 'usage', input: num(usage?.input_tokens), output: num(usage?.output_tokens) }, { type: 'done' }]
  }
  if (json.type === 'turn.failed') {
    const error = json.error as Record<string, unknown> | undefined
    return [{ type: 'error', message: sanitizeExternal(str(error?.message) ?? 'O Codex terminou com erro.') }]
  }
  if (json.type === 'error') return [{ type: 'error', message: sanitizeExternal(str(json.message) ?? 'O Codex terminou com erro.') }]
  return []
}

/** OpenCode `run --format json`. */
export function parseOpenCode(line: string, state: ParseState): CliAgentEvent[] {
  const json = parseJson(line)
  if (!json) return []
  const part = json.part as Record<string, unknown> | undefined
  if (json.type === 'text') return textOnce(str(part?.text) ?? '', state)
  if (json.type === 'reasoning') {
    const text = str(part?.text)
    return text ? [{ type: 'reasoning', text }] : []
  }
  if (json.type === 'step_finish' && part?.reason === 'stop') {
    const tokens = part.tokens as Record<string, unknown> | undefined
    return [{ type: 'usage', input: num(tokens?.input), output: num(tokens?.output) }, { type: 'done' }]
  }
  if (json.type === 'error') {
    const error = json.error as Record<string, unknown> | undefined
    const data = error?.data as Record<string, unknown> | undefined
    return [{ type: 'error', message: sanitizeExternal(str(data?.message) ?? str(error?.name) ?? 'O OpenCode terminou com erro.') }]
  }
  return []
}

/** GitHub Copilot CLI `--output-format json`. */
export function parseCopilot(line: string, state: ParseState): CliAgentEvent[] {
  const json = parseJson(line)
  if (!json || json.ephemeral === true) return []
  const data = json.data as Record<string, unknown> | undefined
  if (json.type === 'assistant.message') {
    const content = str(data?.content) ?? ''
    if (!content.trim()) return []
    return textOnce(state.emitted ? `\n\n${content}` : content, state)
  }
  if (json.type === 'session.error') return [{ type: 'error', message: sanitizeExternal(str(data?.message) ?? 'O Copilot terminou com erro.') }]
  if (json.type === 'result') {
    const code = num(json.exitCode)
    return code && code !== 0 ? [{ type: 'error', message: `O Copilot terminou com erro (código ${code}).` }] : [{ type: 'done' }]
  }
  return []
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

function cursorLaunch(env: NodeJS.ProcessEnv): Launch | null {
  const base = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'cursor-agent', 'versions') : null
  if (!base) return null
  try {
    const versions = readdirSync(base)
      .filter((name) => /^\d{4}\.\d{1,2}\.\d{1,2}(-\d{2}-\d{2}-\d{2})?-[a-f0-9]+$/.test(name))
      .sort()
      .reverse()
    for (const version of versions) {
      const node = join(base, version, 'node.exe')
      const script = join(base, version, 'index.js')
      if (isFile(node) && isFile(script)) return { command: node, prefix: [script] }
    }
  } catch {
    return null
  }
  return null
}

const NOT_USABLE_AGENT = 'Esta CLI não tem um modo só leitura comprovado para pergunta única; o Parallax não a executa para não arriscar mudanças no seu computador.'

export const CLI_DEFINITIONS: CliDefinition[] = [
  {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    binaries: ['gemini'],
    billing: 'Login Google da própria CLI (cota gratuita ou plano da conta).',
    loginArgs: [],
    input: 'stdin',
    buildArgs: (turn) => [
      '-p',
      '',
      '-o',
      'stream-json',
      '--approval-mode',
      'plan',
      // A name that matches no server turns every MCP server off; "none" turns extensions off.
      '--allowed-mcp-server-names',
      '__parallax_none__',
      '-e',
      'none',
      ...modelArgs(turn, '-m'),
    ],
    parse: parseGemini,
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    vendor: 'Alibaba',
    binaries: ['qwen'],
    billing: 'Login da própria Qwen Code (Qwen OAuth ou a chave configurada nela).',
    loginArgs: [],
    input: 'stdin',
    buildArgs: (turn) => [
      '-p',
      '',
      '-o',
      'stream-json',
      '--approval-mode',
      'plan',
      // No context files, hooks, extensions, skills or MCP; and not a single tool call.
      '--safe-mode',
      '--max-tool-calls',
      '0',
      ...modelArgs(turn, '-m'),
    ],
    parse: parseClaudeLike,
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    vendor: 'OpenAI',
    binaries: ['codex'],
    billing: 'Login da própria Codex CLI (plano ChatGPT ou chave configurada nela).',
    loginArgs: ['login'],
    input: 'stdin',
    buildArgs: (turn) => [
      'exec',
      '--json',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--ephemeral',
      // Skips ~/.codex/config.toml: no MCP servers, skills or profiles.
      '--ignore-user-config',
      ...modelArgs(turn, '-m'),
      '-',
    ],
    parse: parseCodex,
  },
  {
    id: 'cursor',
    name: 'Cursor Agent',
    vendor: 'Cursor',
    binaries: ['cursor-agent'],
    billing: 'Login da própria Cursor Agent (plano Cursor).',
    loginArgs: ['login'],
    input: 'stdin',
    extraLaunch: cursorLaunch,
    // --trust only covers the empty temporary folder Parallax creates per turn.
    buildArgs: (turn) => ['-p', '--output-format', 'stream-json', '--mode', 'plan', '--trust', ...modelArgs(turn, '--model')],
    parse: parseClaudeLike,
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'OpenCode',
    binaries: ['opencode'],
    billing: 'Provedor configurado no próprio OpenCode.',
    loginArgs: ['auth', 'login'],
    input: 'stdin',
    buildArgs: (turn) => ['run', '--format', 'json', '--agent', 'plan', ...modelArgs(turn, '-m')],
    parse: parseOpenCode,
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    vendor: 'GitHub',
    binaries: ['copilot'],
    billing: 'Login GitHub da própria Copilot CLI (requisições do seu plano Copilot).',
    loginArgs: ['login'],
    // Piped stdin is not shown to the model when no tool is available, so the
    // turn travels as the prompt argument (bounded by MAX_ARG_PROMPT).
    input: 'arg',
    buildArgs: (turn, ctx) => [
      '-p',
      ctx.prompt,
      '--output-format',
      'json',
      '-s',
      '--no-color',
      '--disable-builtin-mcps',
      // An empty list: the model gets no tool at all.
      '--available-tools=',
      ...modelArgs(turn, '--model'),
    ],
    parse: parseCopilot,
  },
  {
    id: 'grok',
    name: 'Grok CLI',
    vendor: 'xAI',
    binaries: ['grok'],
    billing: 'Login xAI da própria Grok CLI.',
    unusableReason:
      'No teste, a Grok CLI leu arquivos fora da pasta temporária mesmo em modo plan; fica desligada até haver um modo sem ferramentas comprovado.',
  },
  { id: 'kimi', name: 'Kimi Code', vendor: 'Moonshot AI', binaries: ['kimi'], billing: 'Login Kimi.', unusableReason: 'A Kimi Code não aceita modo plan junto com pergunta única (-p).' },
  { id: 'vibe', name: 'Mistral Vibe', vendor: 'Mistral AI', binaries: ['vibe'], billing: 'Plano Mistral.', unusableReason: NOT_USABLE_AGENT },
  { id: 'cline', name: 'Cline CLI', vendor: 'Cline', binaries: ['cline'], billing: 'Provedor do Cline.', unusableReason: 'O Cline roda em modo yolo (aprova tudo) por padrão com pergunta única.' },
  { id: 'aider', name: 'Aider', vendor: 'Aider', binaries: ['aider'], billing: 'Chave configurada no Aider.', unusableReason: 'O Aider trabalha editando um repositório; não tem modo de conversa só leitura.' },
  { id: 'gh', name: 'GitHub CLI', vendor: 'GitHub', binaries: ['gh'], billing: '—', unusableReason: 'O gh não é um chat; o assistente do GitHub é a Copilot CLI (`copilot`).' },
  { id: 'agy', name: 'Antigravity CLI', vendor: 'Google', binaries: ['agy'], billing: 'Login Google.', unusableReason: NOT_USABLE_AGENT },
  { id: 'kiro', name: 'Kiro CLI', vendor: 'Amazon', binaries: ['kiro-cli', 'kiro'], billing: 'Login AWS Builder ID.', unusableReason: NOT_USABLE_AGENT },
  { id: 'goose', name: 'Goose', vendor: 'Block', binaries: ['goose'], billing: 'Provedor do Goose.', unusableReason: NOT_USABLE_AGENT },
  { id: 'kilo', name: 'Kilo CLI', vendor: 'Kilo Code', binaries: ['kilo'], billing: 'Provedor do Kilo.', unusableReason: NOT_USABLE_AGENT },
  { id: 'continue', name: 'Continue CLI', vendor: 'Continue', binaries: ['cn'], billing: 'Provedor do Continue.', unusableReason: NOT_USABLE_AGENT },
  { id: 'crush', name: 'Crush', vendor: 'Charm', binaries: ['crush'], billing: 'Provedor do Crush.', unusableReason: NOT_USABLE_AGENT },
  { id: 'pi', name: 'Pi', vendor: 'Pi', binaries: ['pi'], billing: 'Provedor do Pi.', unusableReason: NOT_USABLE_AGENT },
  { id: 'openhands', name: 'OpenHands', vendor: 'All Hands AI', binaries: ['openhands'], billing: 'Provedor do OpenHands.', unusableReason: NOT_USABLE_AGENT },
  { id: 'hermes', name: 'Hermes Agent', vendor: 'Nous Research', binaries: ['hermes'], billing: 'Provedor do Hermes.', unusableReason: NOT_USABLE_AGENT },
  { id: 'amp', name: 'Amp', vendor: 'Sourcegraph', binaries: ['amp'], billing: 'Plano Amp.', unusableReason: NOT_USABLE_AGENT },
  { id: 'deepseek', name: 'DeepSeek Harness', vendor: 'DeepSeek', binaries: ['deepseek'], billing: 'Chave DeepSeek.', unusableReason: NOT_USABLE_AGENT },
  { id: 'droid', name: 'Factory Droid', vendor: 'Factory', binaries: ['droid'], billing: 'Plano Factory.', unusableReason: NOT_USABLE_AGENT },
  { id: 'auggie', name: 'Auggie', vendor: 'Augment Code', binaries: ['auggie'], billing: 'Plano Augment.', unusableReason: NOT_USABLE_AGENT },
  { id: 'llama', name: 'llama.cpp', vendor: 'ggml', binaries: ['llama-server', 'llama-cli'], billing: 'Local (sem custo).', unusableReason: 'Use o llama-server com o provedor compatível com OpenAI (URL do servidor local).' },
  { id: 'lms', name: 'LM Studio CLI', vendor: 'LM Studio', binaries: ['lms'], billing: 'Local (sem custo).', unusableReason: 'Use o provedor "LM Studio" (API local), já disponível em Provedores.' },
  { id: 'llm', name: 'LLM (Simon Willison)', vendor: 'Comunidade', binaries: ['llm'], billing: 'Chaves configuradas no llm.', unusableReason: NOT_USABLE_AGENT },
  { id: 'sgpt', name: 'ShellGPT', vendor: 'Comunidade', binaries: ['sgpt'], billing: 'Chave OpenAI do sgpt.', unusableReason: NOT_USABLE_AGENT },
  { id: 'fabric', name: 'Fabric', vendor: 'Comunidade', binaries: ['fabric'], billing: 'Provedor do Fabric.', unusableReason: NOT_USABLE_AGENT },
  { id: 'mods', name: 'Mods', vendor: 'Charm', binaries: ['mods'], billing: 'Provedor do Mods.', unusableReason: NOT_USABLE_AGENT },
  { id: 'amux', name: 'amux', vendor: 'Comunidade', binaries: ['amux'], billing: '—', unusableReason: NOT_USABLE_AGENT },
  { id: 'aichat', name: 'AIChat', vendor: 'Comunidade', binaries: ['aichat'], billing: 'Provedor do AIChat.', unusableReason: NOT_USABLE_AGENT },
  {
    id: 'ollama',
    name: 'Ollama',
    vendor: 'Ollama',
    binaries: ['ollama'],
    billing: 'Local (sem custo).',
    unusableReason: 'O Ollama entra pela API local (provedor "Ollama", adicionado automaticamente), não pela linha de comando.',
  },
]

export function definitionFor(id: string): CliDefinition | undefined {
  return CLI_DEFINITIONS.find((d) => d.id === id)
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function nodeOnPath(env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(dir, isWindows ? 'node.exe' : 'node')
    if (isFile(candidate)) return candidate
  }
  return null
}

/**
 * npm writes a `.cmd` shim that runs `node <script>` or an `.exe`; follow it to
 * the real program so nothing goes through a shell.
 */
export function followNpmShim(shimPath: string, text: string, env: NodeJS.ProcessEnv): Launch | null {
  const dir = dirname(shimPath)
  const match = /"%dp0%\\([^"]+)"\s+%\*/i.exec(text) ?? /"%~dp0\\?([^"]+)"\s+%\*/i.exec(text)
  if (!match) return null
  const target = join(dir, match[1])
  if (!isFile(target)) return null
  if (/\.exe$/i.test(target)) return { command: target, prefix: [] }
  const localNode = join(dir, 'node.exe')
  const node = isFile(localNode) ? localNode : nodeOnPath(env)
  return node ? { command: node, prefix: [target] } : null
}

/** Finds how to launch one CLI, without running a shell. */
export function resolveLaunch(def: CliDefinition, env: NodeJS.ProcessEnv = process.env): Launch | null {
  const override = env[`PARALLAX_${def.id.toUpperCase()}_PATH`]?.trim()
  if (override && isAbsolute(override) && isFile(override)) return { command: override, prefix: [] }
  const dirs = (env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const name of def.binaries) {
    for (const dir of dirs) {
      if (isWindows) {
        const exe = join(dir, `${name}.exe`)
        if (isFile(exe)) return { command: exe, prefix: [] }
        const cmd = join(dir, `${name}.cmd`)
        if (isFile(cmd)) {
          try {
            const launch = followNpmShim(cmd, readFileSync(cmd, 'utf8'), env)
            if (launch) return launch
          } catch {
            // Unreadable shim: keep looking.
          }
        }
      } else {
        const bin = join(dir, name)
        if (isFile(bin)) return { command: bin, prefix: [] }
      }
    }
  }
  // Installers that do not touch PATH.
  const home = env.USERPROFILE ?? env.HOME ?? homedir()
  for (const name of def.binaries) {
    for (const dir of [join(home, '.local', 'bin'), join(home, `.${name}`, 'bin'), join(home, `.${name}-code`, 'bin')]) {
      const exe = join(dir, isWindows ? `${name}.exe` : name)
      if (isFile(exe)) return { command: exe, prefix: [] }
    }
  }
  return def.extraLaunch?.(env) ?? null
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export function describeCliFailure(name: string, stderr: string, code: number | null): string {
  const text = stderr.toLowerCase()
  if (/not (logged|signed) in|please (log|sign) ?in|unauthori[sz]ed|authenticat|login required|no credentials|401/.test(text)) {
    return `A ${name} não está logada. Use "Conectar" no card dela em Configurações → Provedores.`
  }
  if (/rate limit|quota|usage limit|429|too many requests|resource_exhausted/.test(text)) {
    return `Limite ou cota da ${name} atingido. Tente de novo mais tarde.`
  }
  if (/plan upgrade|requires a (paid )?plan|forbidden|403/.test(text)) {
    return `Sua conta não tem acesso a este modelo na ${name}.`
  }
  const tail = sanitizeExternal(stderr.trim().split('\n').slice(-3).join(' '))
  return tail || `A ${name} falhou (código ${code ?? 'desconhecido'}).`
}

/** Minimal environment noise filter: Electron flags must not leak into node-based CLIs. */
function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_NO_ATTACH_CONSOLE
  delete env.NODE_OPTIONS
  env.NO_COLOR = '1'
  return env
}

export class CliAgents {
  private readonly runs = new Map<string, ChildProcess>()
  private cache: { at: number; list: CliAgentInfo[] } | null = null
  private scanning: Promise<CliAgentInfo[]> | null = null

  constructor(
    private readonly definitions: CliDefinition[] = CLI_DEFINITIONS,
    private readonly resolve: (def: CliDefinition) => Launch | null = (def) => resolveLaunch(def),
  ) {}

  launchFor(id: string): Launch | null {
    const def = definitionFor(id)
    return def ? this.resolve(def) : null
  }

  /** Detects every known CLI. Only runs `--version`: no turn, no quota. */
  scan(force = false): Promise<CliAgentInfo[]> {
    if (!force && this.cache && Date.now() - this.cache.at < SCAN_TTL_MS) return Promise.resolve(this.cache.list)
    if (this.scanning) return this.scanning
    this.scanning = Promise.all(this.definitions.map((def) => this.inspect(def)))
      .then((list) => {
        this.cache = { at: Date.now(), list }
        return list
      })
      .finally(() => {
        this.scanning = null
      })
    return this.scanning
  }

  private async inspect(def: CliDefinition): Promise<CliAgentInfo> {
    const base: CliAgentInfo = {
      id: def.id,
      name: def.name,
      vendor: def.vendor,
      billing: def.billing,
      installed: false,
      usable: false,
      reason: def.unusableReason,
      canLogin: Array.isArray(def.loginArgs),
    }
    const launch = this.resolve(def)
    if (!launch) return base
    const version = await this.readVersion(launch)
    return {
      ...base,
      installed: true,
      usable: !def.unusableReason && !!def.buildArgs && !!def.parse,
      path: launch.prefix[0] ?? launch.command,
      version,
    }
  }

  private readVersion(launch: Launch): Promise<string | undefined> {
    return new Promise((resolve) => {
      let out = ''
      let child: ChildProcess
      try {
        child = spawn(launch.command, [...launch.prefix, '--version'], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: childEnv(),
          cwd: tmpdir(),
        })
      } catch {
        resolve(undefined)
        return
      }
      const timer = setTimeout(() => this.killTree(child), 15_000)
      child.stdout?.on('data', (chunk: Buffer) => {
        if (out.length < 4000) out += chunk.toString('utf8')
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        if (out.length < 4000) out += chunk.toString('utf8')
      })
      child.on('error', () => {
        clearTimeout(timer)
        resolve(undefined)
      })
      child.on('close', () => {
        clearTimeout(timer)
        resolve(/(\d+\.\d+(?:\.\d+)?(?:[-.][0-9A-Za-z]+)?)/.exec(out)?.[1])
      })
    })
  }

  /** One seat turn, read-only, in an empty temporary folder. */
  async stream(id: string, cliId: string, turn: CliAgentTurn, onEvent: (event: CliAgentEvent) => void): Promise<void> {
    const def = definitionFor(cliId)
    if (!def || def.unusableReason || !def.buildArgs || !def.parse) {
      onEvent({ type: 'error', message: def?.unusableReason ?? 'CLI desconhecida para o Parallax.' })
      return
    }
    const launch = this.resolve(def)
    if (!launch) {
      onEvent({ type: 'error', message: `A ${def.name} não foi encontrada nesta máquina.` })
      return
    }
    const prompt = buildPrompt(turn)
    if (def.input === 'arg' && prompt.length > MAX_ARG_PROMPT) {
      onEvent({
        type: 'error',
        message: `A conversa passou do tamanho que a ${def.name} aceita por linha de comando (${MAX_ARG_PROMPT.toLocaleString('pt-BR')} caracteres). Use outra IA neste turno ou comece uma conversa nova.`,
      })
      return
    }
    const cwd = await mkdtemp(join(tmpdir(), `parallax-${def.id}-`))
    const promptFile = join(cwd, 'conversa.md')
    if (def.input === 'file') await writeFile(promptFile, prompt, 'utf8')
    const args = [...launch.prefix, ...def.buildArgs(turn, { prompt, promptFile })]

    let child: ChildProcess
    try {
      child = spawn(launch.command, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: childEnv() })
    } catch (err) {
      onEvent({ type: 'error', message: describeCliFailure(def.name, String(err), null) })
      await rm(cwd, { recursive: true, force: true }).catch(() => undefined)
      return
    }
    this.runs.set(id, child)

    const state: ParseState = { emitted: '' }
    let stderr = ''
    let buffer = ''
    let finished = false
    let timedOut = false

    const deltaOut = createRedactingEmitter((text) => onEvent({ type: 'delta', text }))
    const reasoningOut = createRedactingEmitter((text) => onEvent({ type: 'reasoning', text }))
    const emit = (event: CliAgentEvent) => {
      if (finished) return
      if (event.type === 'delta') deltaOut.push(event.text)
      else if (event.type === 'reasoning') reasoningOut.push(event.text)
      else {
        deltaOut.flush()
        reasoningOut.flush()
        if (event.type === 'done' || event.type === 'error') finished = true
        onEvent(event)
      }
    }
    const feed = (line: string) => {
      for (const event of def.parse!(line, state)) emit(event)
    }

    const watchdog = setTimeout(() => {
      timedOut = true
      emit({ type: 'error', message: `A ${def.name} não respondeu em ${TURN_TIMEOUT_MS / 60_000} minutos.` })
      this.cancel(id)
    }, TURN_TIMEOUT_MS)

    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        feed(buffer.slice(0, index))
        buffer = buffer.slice(index + 1)
        index = buffer.indexOf('\n')
      }
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < 20_000) stderr += chunk
    })

    await new Promise<void>((resolve) => {
      child.on('error', (err) => {
        clearTimeout(watchdog)
        emit({ type: 'error', message: describeCliFailure(def.name, String(err.message), null) })
        resolve()
      })
      child.on('close', (code) => {
        clearTimeout(watchdog)
        if (buffer.trim()) feed(buffer)
        deltaOut.flush()
        reasoningOut.flush()
        if (!finished && !timedOut) {
          if (code === 0 && state.emitted) emit({ type: 'done' })
          else emit({ type: 'error', message: describeCliFailure(def.name, stderr, code) })
        }
        resolve()
      })
      child.stdin?.on('error', () => undefined)
      child.stdin?.end(def.input === 'stdin' ? prompt : '')
    })

    this.runs.delete(id)
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined)
  }

  private killTree(child: ChildProcess): void {
    if (isWindows && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      child.kill('SIGTERM')
    }
  }

  cancel(id: string): void {
    const child = this.runs.get(id)
    if (!child) return
    this.killTree(child)
    this.runs.delete(id)
  }

  cancelAll(): void {
    for (const id of Array.from(this.runs.keys())) this.cancel(id)
  }
}
