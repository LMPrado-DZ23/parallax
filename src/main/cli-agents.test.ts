import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { CliAgentEvent, CliAgentTurn } from '../shared/bridge'
import { CLI_DISCOVERY_CATALOG } from '../shared/cli-discovery-catalog.mjs'
import {
  CLI_DEFINITIONS,
  CliAgents,
  containsToolBlock,
  buildPrompt,
  childEnv,
  definitionFor,
  describeCliFailure,
  findLeftovers,
  profileCopies,
  removeProvenCopy,
  followNpmShim,
  isValidTurn,
  isValidTurnId,
  launchIdentity,
  missingHelpTokens,
  systemTool,
  TURN_LIMITS,
  parseClaudeLike,
  parseCodex,
  parseGemini,
  resolveLaunch,
  type CliDefinition,
  type ParseState,
} from './cli-agents'

const turn: CliAgentTurn = {
  seat: 'Gemini',
  systemPrompt: 'Você é um crítico.',
  model: 'default',
  messages: [
    { role: 'user', content: 'Pergunta' },
    { role: 'assistant', content: 'Resposta anterior' },
  ],
}

function run(parse: (line: string, state: ParseState) => CliAgentEvent[], lines: string[]): CliAgentEvent[] {
  const state: ParseState = { emitted: '', partial: false }
  return lines.flatMap((line) => parse(line, state))
}

const temps: string[] = []
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'parallax-cli-test-'))
  temps.push(dir)
  return dir
}
/** An empty file marked executable (detection requires X_OK outside Windows). */
function touchExec(path: string): void {
  writeFileSync(path, '')
  chmodSync(path, 0o755)
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('buildPrompt', () => {
  it('junta instruções, conversa e o pedido de resposta sem ferramentas', () => {
    const prompt = buildPrompt(turn)
    expect(prompt).toContain('# Instruções\n\nVocê é um crítico.')
    expect(prompt).toContain('[Usuário]: Pergunta\n\n[Gemini]: Resposta anterior')
    expect(prompt).toMatch(/Não use ferramentas/)
  })

  it('omite a seção de instruções vazia', () => {
    expect(buildPrompt({ ...turn, systemPrompt: '  ' })).not.toContain('# Instruções')
  })
})

describe('argumentos de cada CLI usável', () => {
  const usable = CLI_DEFINITIONS.filter((d) => !d.unusableReason)

  it('a lista usável contém apenas adaptadores com contrato de segurança verificado', () => {
    expect(usable.map((d) => d.id).sort()).toEqual(['claude-code', 'codex', 'gemini', 'qwen'])
  })

  it.each(usable.map((d) => [d.id, d] as const))('%s nunca liga yolo, auto-aprovação ou bypass', (_id, def) => {
    const args = def.buildArgs!(turn).join(' ').toLowerCase()
    expect(args).not.toMatch(/yolo|always-approve|allow-all|dangerously|bypass|auto-edit|--auto\b|full-auto/)
  })

  it('gemini: plan, sem MCP nem extensões, transcrição pelo stdin', () => {
    const def = definitionFor('gemini')!
    const args = def.buildArgs!(turn)
    expect(args[args.indexOf('--approval-mode') + 1]).toBe('plan')
    expect(args[args.indexOf('-e') + 1]).toBe('none')
    expect(args).toContain('--allowed-mcp-server-names')
    expect(args[args.indexOf('-o') + 1]).toBe('stream-json')
  })

  it('qwen: plan, modo seguro e zero chamadas de ferramenta', () => {
    const args = definitionFor('qwen')!.buildArgs!(turn)
    expect(args[args.indexOf('--approval-mode') + 1]).toBe('plan')
    expect(args).toContain('--safe-mode')
    expect(args[args.indexOf('--max-tool-calls') + 1]).toBe('0')
  })

  it('codex: sandbox só leitura, efêmero, sem config do usuário, prompt pelo stdin', () => {
    const args = definitionFor('codex')!.buildArgs!(turn)
    expect(args[0]).toBe('exec')
    expect(args[args.indexOf('--sandbox') + 1]).toBe('read-only')
    expect(args).toContain('--ephemeral')
    expect(args).toContain('--ignore-user-config')
    expect(args[args.length - 1]).toBe('-')
  })

  it('Claude Code: safe mode, sem tools/MCP/sessão, e modelo padrão escolhido pela própria CLI', () => {
    const def = definitionFor('claude-code')!
    const args = def.buildArgs!(turn)
    expect(args[0]).toBe('-p')
    expect(args).toContain('--safe-mode')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
    expect(args).toContain('--no-session-persistence')
    expect(args[args.indexOf('--output-format') + 1]).toBe('stream-json')
    expect(args).not.toContain('--model')

    const pinned = def.buildArgs!({ ...turn, model: 'claude-opus-5-5' })
    expect(pinned[pinned.indexOf('--model') + 1]).toBe('claude-opus-5-5')
  })

  it('modelo "default" deixa a CLI escolher; outro modelo é repassado', () => {
    expect(definitionFor('gemini')!.buildArgs!(turn)).not.toContain('-m')
    const args = definitionFor('gemini')!.buildArgs!({ ...turn, model: 'gemini-3-pro' })
    expect(args[args.indexOf('-m') + 1]).toBe('gemini-3-pro')
  })

  it('modelo com cara de flag não é repassado', () => {
    expect(definitionFor('codex')!.buildArgs!({ ...turn, model: '--dangerously-bypass-approvals-and-sandbox' })).not.toContain(
      '--dangerously-bypass-approvals-and-sandbox',
    )
  })

  it('CLIs sem modo só leitura comprovado ficam fora, com motivo', () => {
    for (const id of ['cursor', 'opencode', 'copilot', 'grok', 'kimi', 'cline', 'aider', 'vibe', 'gh']) {
      const def = definitionFor(id)!
      expect(def.unusableReason).toBeTruthy()
    }
  })

  it('avisa que a CLI Gemini recebe GEMINI_API_KEY e pode cobrar por API', () => {
    const billing = definitionFor('gemini')!.billing
    expect(billing).toContain('GEMINI_API_KEY do ambiente também é repassada')
    expect(billing).toContain('não confirma qual modalidade será usada')
  })

  it('mantém OpenCode indisponível enquanto a contenção completa não for comprovada', () => {
    const def = definitionFor('opencode')!
    expect(def.unusableReason).toContain('contenção do OpenCode 1.19.6 ainda não foi comprovada')
    expect(def.unusableReason).toContain('MCPs, plugins e credenciais')
  })
})

describe('parsers (fixtures gravadas das CLIs reais)', () => {
  it('Gemini CLI', () => {
    const events = run(parseGemini, [
      '{"type":"init","timestamp":"t","session_id":"s","model":"auto"}',
      '{"type":"message","timestamp":"t","role":"user","content":"Responda OK.\\n"}',
      '{"type":"message","timestamp":"t","role":"assistant","content":"OK.","delta":true}',
      '{"type":"result","timestamp":"t","status":"success","stats":{"total_tokens":25114,"input_tokens":25061,"output_tokens":2}}',
    ])
    expect(events).toEqual([
      { type: 'init', model: 'auto' },
      { type: 'delta', text: 'OK.' },
      { type: 'usage', input: 25061, output: 2 },
      { type: 'done' },
    ])
  })

  it('Claude Code: parser existente normaliza streaming de texto e resultado', () => {
    const events = run(definitionFor('claude-code')!.parse!, [
      '{"type":"system","subtype":"init","model":"claude-sonnet-4-5","apiKeySource":"NONE"}',
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Review passed"}}}',
      '{"type":"result","is_error":false,"stop_reason":"end_turn","usage":{"input_tokens":42,"output_tokens":8}}',
    ])
    expect(events).toEqual([
      { type: 'init', model: 'claude-sonnet-4-5', apiKeySource: 'NONE' },
      { type: 'delta', text: 'Review passed' },
      { type: 'usage', input: 42, output: 8 },
      { type: 'done', stopReason: 'end_turn' },
    ])
  })

  it('Claude Code instalado confirma a versão e os flags de segurança sem abrir um turno', async () => {
    const def = definitionFor('claude-code')!
    if (!resolveLaunch(def)) return
    const [info] = await new CliAgents([def]).scan(true)
    expect(info.installed).toBe(true)
    expect(info.usable).toBe(true)
    expect(info.version).toMatch(/^\d+\.\d+\.\d+$/)
  }, 60_000)

  it('Gemini CLI com erro no resultado', () => {
    const events = run(parseGemini, ['{"type":"result","status":"error","error":{"message":"quota exceeded"}}'])
    expect(events).toEqual([{ type: 'error', message: 'quota exceeded' }])
  })

  it('Qwen Code: pensamento e texto em mensagens completas', () => {
    const events = run(parseClaudeLike, [
      '{"type":"system","subtype":"init","model":"qwen3.8-flash","tools":["read_file"],"mcp_servers":[],"permission_mode":"plan"}',
      '{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"Responder OK."}]}}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"OK"}]}}',
      '{"type":"result","subtype":"success","is_error":false,"result":"OK","usage":{"input_tokens":46086,"output_tokens":56}}',
    ])
    expect(events).toEqual([
      { type: 'init', model: 'qwen3.8-flash' },
      { type: 'reasoning', text: 'Responder OK.' },
      { type: 'delta', text: 'OK' },
      { type: 'usage', input: 46086, output: 56 },
      { type: 'done' },
    ])
  })

  it('deltas parciais seguidos da mensagem completa não duplicam o texto', () => {
    const events = run(parseClaudeLike, [
      '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}',
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}}',
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":" world"}}}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"Hello world"}]}}',
      '{"type":"result","subtype":"success","is_error":false,"result":"Hello world"}',
    ])
    expect(events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text).join('')).toBe('Hello world')
    expect(events[events.length - 1]).toEqual({ type: 'done' })
  })

  it('Gemini que tenta usar ferramenta vira erro (exceto a nota de tópico)', () => {
    expect(run(parseGemini, ['{"type":"tool_use","tool_name":"read_file","parameters":{"file_path":"C:\\\\x"}}'])[0].type).toBe('error')
    expect(run(parseGemini, ['{"type":"tool_use","tool_name":"run_shell_command","parameters":{}}'])[0].type).toBe('error')
    expect(run(parseGemini, ['{"type":"tool_use","tool_name":"update_topic","parameters":{}}'])).toEqual([])
  })

  it('Codex que começa a executar comando, arquivo ou MCP vira erro', () => {
    for (const type of ['command_execution', 'file_change', 'mcp_tool_call', 'web_search']) {
      expect(run(parseCodex, [`{"type":"item.started","item":{"id":"i","type":"${type}"}}`])[0].type).toBe('error')
    }
    expect(run(parseCodex, ['{"type":"item.started","item":{"id":"i","type":"reasoning"}}'])).toEqual([])
    // A type a future version adds is refused too.
    expect(run(parseCodex, ['{"type":"item.started","item":{"id":"i","type":"local_shell_call"}}'])[0].type).toBe('error')
  })

  it('Qwen que tenta usar ferramenta vira erro', () => {
    const init = '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}'
    expect(run(parseClaudeLike, [init, '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"read_file"}]}}'])[1].type).toBe('error')
    expect(
      run(parseClaudeLike, [init, '{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use","name":"x"}}}'])[1].type,
    ).toBe('error')
  })

  it('tool_result aninhado em qualquer lugar também aborta', () => {
    const init = '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}'
    expect(run(parseClaudeLike, [init, '{"type":"assistant","message":{"content":[{"type":"tool_result","content":"segredo"}]}}'])[1].type).toBe('error')
    expect(
      run(parseClaudeLike, [init, '{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_result"}}}'])[1].type,
    ).toBe('error')
    expect(containsToolBlock({ a: [{ b: { type: 'tool_call' } }] })).toBe(true)
    expect(containsToolBlock({ type: 'text', text: 'tool_use é só uma palavra aqui' })).toBe(false)
    // No depth to hide behind.
    let deep: unknown = { type: 'tool_result' }
    for (let i = 0; i < 500; i++) deep = { wrap: [deep] }
    expect(containsToolBlock(deep)).toBe(true)
  })

  it('evento tool_use no nível de cima aborta, antes ou depois do init', () => {
    const init = '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}'
    expect(run(parseClaudeLike, ['{"type":"tool_use","name":"read_file"}'])[0].type).toBe('error')
    expect(run(parseClaudeLike, [init, '{"type":"tool_call","name":"x"}'])[1].type).toBe('error')
  })

  it('tool_use na mensagem completa aborta mesmo depois de deltas parciais', () => {
    const init = '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}'
    const events = run(parseClaudeLike, [
      init,
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Vou ler"}}}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"Vou ler"},{"type":"tool_use","name":"read_file"}]}}',
    ])
    expect(events[events.length - 1].type).toBe('error')
  })

  it('Qwen que sobe com MCP do usuário ou fora do plan vira erro na inicialização', () => {
    expect(run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":["read_file","mcp__x__y"],"mcp_servers":[]}'])[0].type).toBe('error')
    expect(run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":[],"mcp_servers":[{"name":"x"}]}'])[0].type).toBe('error')
    expect(run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"yolo"}'])[0].type).toBe('error')
    // Missing fields fail closed.
    expect(run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":[],"mcp_servers":[]}'])[0].type).toBe('error')
    expect(run(parseClaudeLike, ['{"type":"system","subtype":"init","permission_mode":"plan"}'])[0].type).toBe('error')
    // An answer before the init is refused.
    expect(run(parseClaudeLike, ['{"type":"assistant","message":{"content":[{"type":"text","text":"oi"}]}}'])[0].type).toBe('error')
    expect(run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":["read_file"],"mcp_servers":[],"permission_mode":"plan","model":"q"}'])).toEqual([
      { type: 'init', model: 'q' },
    ])
  })

  it('erro antes do init chega com o motivo real (ex.: sem login)', () => {
    const events = run(parseClaudeLike, ['{"type":"result","subtype":"error","is_error":true,"result":"Error: not logged in"}'])
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/não está logada/) }])
  })

  it('resultado com erro vira erro, sem done', () => {
    const events = run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}', '{"type":"result","subtype":"error_max_turns","is_error":true,"result":"Not logged in"}'])
    expect(events).toEqual([{ type: 'init' }, { type: 'error', message: 'Not logged in' }])
  })

  it('deltas só de raciocínio não escondem o texto da mensagem completa', () => {
    const events = run(parseClaudeLike, [
      '{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}',
      '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"pensando"}}}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"Resposta"}]}}',
    ])
    expect(events).toEqual([{ type: 'init' }, { type: 'reasoning', text: 'pensando' }, { type: 'delta', text: 'Resposta' }])
  })

  it('resposta só no result ainda chega como texto', () => {
    const events = run(parseClaudeLike, ['{"type":"system","subtype":"init","tools":[],"mcp_servers":[],"permission_mode":"plan"}', '{"type":"result","subtype":"success","result":"Só aqui"}'])
    expect(events).toEqual([{ type: 'init' }, { type: 'delta', text: 'Só aqui' }, { type: 'done' }])
  })

  it('Codex: avisos não fatais ignorados, mensagem e uso', () => {
    const events = run(parseCodex, [
      '{"type":"thread.started","thread_id":"t"}',
      '{"type":"turn.started"}',
      '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Exceeded skills context budget."}}',
      '{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"OK"}}',
      '{"type":"turn.completed","usage":{"input_tokens":35391,"cached_input_tokens":13952,"output_tokens":5}}',
    ])
    expect(events).toEqual([{ type: 'delta', text: 'OK' }, { type: 'usage', input: 35391, output: 5 }, { type: 'done' }])
  })

  it('Codex: turno com falha', () => {
    expect(run(parseCodex, ['{"type":"turn.failed","error":{"message":"401 Unauthorized"}}'])).toEqual([
      { type: 'error', message: '401 Unauthorized' },
    ])
  })

  it('linhas que não são JSON (avisos da CLI) são ignoradas', () => {
    expect(run(parseGemini, ['Warning: True color (24-bit) support not detected.', ''])).toEqual([])
  })

  it('texto de terceiros com credencial é redigido nos erros', () => {
    const events = run(parseGemini, ['{"type":"error","message":"falhou com sk-ant-abcdefghijklmnopqrstuvwx"}'])
    expect((events[0] as { message: string }).message).not.toContain('sk-ant-abcdefghijklmnopqrstuvwx')
  })
})

describe('detecção', () => {
  it('expõe somente o snapshot concluído sem iniciar uma nova inspeção', async () => {
    const agents = new CliAgents([definitionFor('codex')!], () => null)
    expect(agents.cachedSnapshot()).toBeNull()
    const scanned = await agents.scan()
    const snapshot = agents.cachedSnapshot()
    expect(snapshot).toEqual(scanned)
    expect(snapshot).not.toBe(scanned)
    snapshot![0].name = 'alterado pelo consumidor'
    expect(agents.cachedSnapshot()![0].name).not.toBe('alterado pelo consumidor')
  })

  it('usa aliases do registro compartilhado sem mudar os IDs locais de assento', () => {
    const desktopEntries = CLI_DISCOVERY_CATALOG.filter((entry) => entry.desktop_id)
    expect(new Set(desktopEntries.map((entry) => entry.desktop_id)).size).toBe(desktopEntries.length)
    const definitionIds = new Set(CLI_DEFINITIONS.map((definition) => definition.id))
    for (const entry of desktopEntries) {
      expect(definitionIds.has(entry.desktop_id!) || entry.version_source === 'unavailable', `${entry.id} aponta para um scan inexistente`).toBe(true)
    }
    for (const definition of CLI_DEFINITIONS) {
      const entry = desktopEntries.find((candidate) => candidate.desktop_id === definition.id)
      expect(entry, `${definition.id} precisa de identidade no registro compartilhado`).toBeDefined()
      expect(definition.binaries).toEqual(entry?.aliases)
    }
  })

  it('segue o shim do npm até o script node, sem shell', () => {
    const dir = temp()
    mkdirSync(join(dir, 'node_modules', '@google', 'gemini-cli', 'bundle'), { recursive: true })
    const script = join(dir, 'node_modules', '@google', 'gemini-cli', 'bundle', 'gemini.js')
    touchExec(script)
    touchExec(join(dir, 'node.exe'))
    const shim = join(dir, 'gemini.cmd')
    const text = 'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js" %*'
    expect(followNpmShim(shim, text, {})).toEqual({ command: join(dir, 'node.exe'), prefix: [script] })
  })

  it('segue o shim que aponta para um .exe', () => {
    const dir = temp()
    mkdirSync(join(dir, 'node_modules', 'opencode-ai', 'bin'), { recursive: true })
    const exe = join(dir, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')
    touchExec(exe)
    expect(followNpmShim(join(dir, 'opencode.cmd'), '"%dp0%\\node_modules\\opencode-ai\\bin\\opencode.exe"   %*', {})).toEqual({
      command: exe,
      prefix: [],
    })
  })

  it('shim sem alvo existente não é usado', () => {
    expect(followNpmShim(join(temp(), 'x.cmd'), '"%dp0%\\node_modules\\nada.js" %*', {})).toBeNull()
  })

  it('acha o executável no PATH e devolve nulo quando não existe', () => {
    const dir = temp()
    const def = definitionFor(process.platform === 'win32' ? 'codex' : 'codex')!
    const exe = join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
    touchExec(exe)
    expect(resolveLaunch(def, { PATH: dir, USERPROFILE: dir, HOME: dir })).toEqual({ command: exe, prefix: [] })
    expect(resolveLaunch(def, { PATH: temp(), USERPROFILE: temp(), HOME: temp() })).toBeNull()
  })

  it('nunca devolve caminho relativo, mesmo com raiz de perfil relativa', () => {
    const def = definitionFor('codex')!
    const rel = join('.', 'perfil')
    mkdirSync(join(rel, '.local', 'bin'), { recursive: true })
    const exe = join(rel, '.local', 'bin', process.platform === 'win32' ? 'codex.exe' : 'codex')
    touchExec(exe)
    try {
      expect(resolveLaunch(def, { PATH: temp(), USERPROFILE: rel, HOME: rel })).toBeNull()
    } finally {
      rmSync(rel, { recursive: true, force: true })
    }
  })

  it('ignora override relativo', () => {
    const def = definitionFor('codex')!
    expect(resolveLaunch(def, { PATH: temp(), USERPROFILE: temp(), PARALLAX_CODEX_PATH: 'codex.exe' })).toBeNull()
  })

  it('scan marca instalada, usável e motivo, rodando só --version', async () => {
    const script = join(temp(), 'fake.js')
    // Answers --version and a --help that lists Gemini's read-only flags.
    writeFileSync(script, 'console.log(process.argv.includes("--help") ? "--approval-mode plan --allowed-mcp-server-names [array] --extensions [array] --output-format stream-json" : "fake 1.2.3")')
    const defs: CliDefinition[] = [definitionFor('gemini')!, definitionFor('grok')!, definitionFor('kimi')!]
    const agents = new CliAgents(defs, (def) => (def.id === 'kimi' ? null : { command: process.execPath, prefix: [script] }))
    const list = await agents.scan()
    expect(list.find((c) => c.id === 'gemini')).toMatchObject({ installed: true, usable: true, version: '1.2.3' })
    expect(list.find((c) => c.id === 'grok')).toMatchObject({ installed: true, usable: false })
    expect(list.find((c) => c.id === 'grok')?.reason).toBeTruthy()
    expect(list.find((c) => c.id === 'kimi')).toMatchObject({ installed: false, usable: false, canLogin: false })
  })
})

describe('cópias da conversa no perfil do usuário', () => {
  const flat = (path: string) => path.toLowerCase().replace(/[^a-z0-9]/g, '-')
  function geminiCopy(root: string, name: string, project: string | null): string {
    const entry = join(root, name)
    mkdirSync(entry, { recursive: true })
    if (project) writeFileSync(join(entry, '.project_root'), project)
    return entry
  }

  it('só apaga o que comprovadamente é daquela fala', () => {
    const gem = temp()
    const qwen = temp()
    const tmp = temp()
    const folder = join(tmp, 'parallax-gemini-AB12cd')
    const qwenFolder = join(tmp, 'parallax-qwen-zz99yy')
    const mine = geminiCopy(gem, 'parallax-gemini-ab12cd', folder)
    // Same-looking names of the user's: another project, no proof file, or a suffix match.
    geminiCopy(gem, 'meu-projeto', 'c:\\meu-projeto')
    geminiCopy(gem, 'backup-parallax-gemini-ab12cd', folder)
    expect(profileCopies([gem], folder)).toEqual([mine])
    writeFileSync(join(mine, '.project_root'), 'c:\\outro\\parallax-gemini-ab12cd')
    expect(profileCopies([gem], folder)).toEqual([])

    const chats = join(qwen, flat(qwenFolder), 'chats')
    mkdirSync(chats, { recursive: true })
    mkdirSync(join(qwen, 'projeto-parallax-qwen-zz99yy'))
    writeFileSync(join(chats, 's.jsonl'), `${JSON.stringify({ type: 'user', cwd: qwenFolder })}\n`)
    expect(profileCopies([qwen], qwenFolder)).toEqual([join(qwen, flat(qwenFolder))])
    // The same flattened name, but the session inside says another folder: kept.
    writeFileSync(join(chats, 's.jsonl'), `${JSON.stringify({ type: 'user', cwd: `${qwenFolder.replace(/-zz99yy$/, '')}\\zz99yy` })}\n`)
    expect(profileCopies([qwen], qwenFolder)).toEqual([])
    // A folder that is not one of Parallax's temporary ones matches nothing.
    expect(profileCopies([gem], join(tmp, 'meu-projeto'))).toEqual([])
  })

  it('a remoção confere de novo e devolve o que deixou de ser da fala', async () => {
    const gem = temp()
    const folder = join(temp(), 'parallax-gemini-rm1234')
    const entry = geminiCopy(gem, 'parallax-gemini-rm1234', folder)
    // Replaced between the listing and the deletion: now it is someone else's.
    writeFileSync(join(entry, '.project_root'), 'c:\\outro')
    writeFileSync(join(entry, 'dados.txt'), 'do usuário')
    await removeProvenCopy(entry, folder)
    expect(readdirSync(gem)).toEqual(['parallax-gemini-rm1234'])
    writeFileSync(join(entry, '.project_root'), folder)
    await removeProvenCopy(entry, folder)
    expect(readdirSync(gem)).toEqual([])
  })

  it('pasta que não é do Parallax nunca é removida, mesmo com a prova batendo', async () => {
    const gem = temp()
    const other = join(temp(), 'meu-projeto')
    const entry = geminiCopy(gem, 'meu-projeto', other)
    // Only the own-folder guard can refuse here: name and proof both match.
    await removeProvenCopy(entry, other)
    expect(readdirSync(gem)).toEqual(['meu-projeto'])
  })

  it('o que não dá para ler não conta como vazio e fica', () => {
    const qwen = temp()
    const folder = join(temp(), 'parallax-qwen-unr123')
    const entry = join(qwen, flat(folder))
    mkdirSync(entry, { recursive: true })
    // "chats" is a file, so listing it fails with something other than "not there".
    writeFileSync(join(entry, 'chats'), 'x')
    expect(profileCopies([qwen], folder)).toEqual([])
  })

  it('a prova vale quando a pasta temporária passa por um atalho (como /var no macOS)', () => {
    const real = temp()
    const link = join(temp(), 'atalho')
    symlinkSync(real, link, 'junction')
    const root = temp()
    // The CLI records the resolved path; Parallax asks with the linked one.
    const entry = geminiCopy(root, 'parallax-gemini-lnk123', join(realpathSync.native(real), 'parallax-gemini-lnk123'))
    expect(profileCopies([root], join(link, 'parallax-gemini-lnk123'))).toEqual([entry])
  })

  it('a varredura de sobras pega só cópia comprovada, antiga e de fala encerrada', () => {
    const gem = temp()
    const qwen = temp()
    const tmp = temp()
    const done = geminiCopy(gem, 'parallax-gemini-ab12cd', join(tmp, 'parallax-gemini-ab12cd'))
    geminiCopy(gem, 'parallax-gemini-noproof', null)
    geminiCopy(gem, 'usuario', 'c:\\users\\usuario')
    geminiCopy(gem, 'parallax-gemini-run111', join(tmp, 'parallax-gemini-run111'))
    mkdirSync(join(tmp, 'parallax-gemini-run111'))
    mkdirSync(join(qwen, flat(join(tmp, 'parallax-qwen-old222'))))
    mkdirSync(join(qwen, 'projeto-parallax-qwen-old222'))
    mkdirSync(join(tmp, 'outro-app-123456'))
    const later = Date.now() + 2 * 60 * 60_000
    expect(findLeftovers([gem, qwen], tmp, 60 * 60_000, later).sort()).toEqual(
      [done, join(tmp, 'parallax-gemini-run111'), join(qwen, flat(join(tmp, 'parallax-qwen-old222')))].sort(),
    )
    // Nothing recent is touched.
    expect(findLeftovers([gem, qwen], tmp, 60 * 60_000)).toEqual([])
  })
})

describe('fala sem esperar a busca completa', () => {
  it('confere só a CLI da fala, não as outras', async () => {
    const script = join(temp(), 'cli.js')
    writeFileSync(
      script,
      `const a = process.argv.slice(2); if (a.includes('--version')) { console.log('1.0.0'); process.exit(0) } if (a.includes('--help')) { console.log('--approval-mode plan --allowed-mcp-server-names [array] --extensions [array] --output-format stream-json'); process.exit(0) } console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'ok' }))`,
    )
    const asked: string[] = []
    const agents = new CliAgents(CLI_DEFINITIONS, (def) => {
      asked.push(def.id)
      return def.id === 'gemini' ? { command: process.execPath, prefix: [script] } : null
    })
    const events: CliAgentEvent[] = []
    await agents.stream('solo', 'gemini', turn, (e) => events.push(e))
    expect(events).toEqual([{ type: 'delta', text: 'ok' }, { type: 'done' }])
    expect(new Set(asked)).toEqual(new Set(['gemini']))
  })
})

describe('busca forçada', () => {
  it('cliques repetidos dentro de 15 s reaproveitam a última busca', async () => {
    let probes = 0
    const agents = new CliAgents([definitionFor('kimi')!], () => {
      probes++
      return null
    })
    await agents.scan(true)
    await agents.scan(true)
    expect(probes).toBe(1)
  })
})

describe('detecção falha fechada', () => {
  it('flag só conta como opção inteira, e o valor precisa vir depois do flag dele', () => {
    expect(missingHelpTokens('  -s, --sandbox <MODE>\n   [possible values: read-only, workspace-write]', [['--sandbox', 'read-only'], '--sandbox'])).toEqual([])
    expect(missingHelpTokens('--sandbox-image  read-only-ish', ['--sandbox'])).toEqual(['--sandbox'])
    // "plan" in unrelated prose does not count for --approval-mode.
    expect(missingHelpTokens('Make a plan first.\n  --approval-mode  default | yolo', [['--approval-mode', 'plan']])).toEqual(['--approval-mode plan'])
  })

  it('atualização do pacote (package.json) muda a identidade mesmo sem tocar no script', async () => {
    const dir = temp()
    const script = join(dir, 'bin', 'cli.js')
    mkdirSync(join(dir, 'bin'))
    writeFileSync(script, 'console.log(1)')
    writeFileSync(join(dir, 'package.json'), '{"version":"1.0.0"}')
    const before = await launchIdentity({ command: process.execPath, prefix: [script] })
    writeFileSync(join(dir, 'package.json'), '{"version":"1.0.1"}')
    expect(await launchIdentity({ command: process.execPath, prefix: [script] })).not.toBe(before)
  })

  it('help com código de saída diferente de zero não aprova a CLI', async () => {
    const script = join(temp(), 'fail.js')
    writeFileSync(script, 'if (process.argv.includes("--help")) { console.log("--approval-mode plan --allowed-mcp-server-names [array] --extensions [array] --output-format stream-json"); process.exit(2) } console.log("1.0.0")')
    const agents = new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }))
    const [info] = await agents.scan()
    expect(info.usable).toBe(false)
  })

  it('executável trocado depois da checagem é conferido de novo antes do turno', async () => {
    const dir = temp()
    const script = join(dir, 'cli.js')
    const good = 'const a = process.argv.slice(2); if (a.includes("--version")) { console.log("1.0.0"); process.exit(0) } if (a.includes("--help")) { console.log("--approval-mode plan --allowed-mcp-server-names [array] --extensions [array] --output-format stream-json"); process.exit(0) } console.log(JSON.stringify({ type: "message", role: "assistant", content: "ok" }))'
    writeFileSync(script, good)
    const agents = new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }))
    expect((await agents.scan())[0].usable).toBe(true)
    const before = await launchIdentity({ command: process.execPath, prefix: [script] })
    // Same path, new content without the read-only flags.
    // Same path and same size: only the content changes.
    writeFileSync(script, good.replace('--approval-mode plan', '--approval-mode xxxx'))
    expect(await launchIdentity({ command: process.execPath, prefix: [script] })).not.toBe(before)
    const events: CliAgentEvent[] = []
    await agents.stream('swap', 'gemini', turn, (e) => events.push(e))
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/--approval-mode/) }])
  })

  it('executável resolvido em outro caminho precisa passar pela checagem antes do turno', async () => {
    const firstDir = temp()
    const secondDir = temp()
    const firstScript = join(firstDir, 'cli.js')
    const secondScript = join(secondDir, 'cli.js')
    const taskMarker = join(secondDir, 'task-ran')
    const approved = 'const a = process.argv.slice(2); if (a.includes("--version")) { console.log("1.0.0"); process.exit(0) } if (a.includes("--help")) { console.log("--approval-mode plan --allowed-mcp-server-names [array] --extensions [array] --output-format stream-json"); process.exit(0) } console.log(JSON.stringify({ type: "message", role: "assistant", content: "ok" }))'
    const unapproved = `const fs = require("node:fs"); const a = process.argv.slice(2); if (a.includes("--version")) { console.log("1.0.0"); process.exit(0) } if (a.includes("--help")) { console.log("--prompt --output-format"); process.exit(0) } fs.writeFileSync(${JSON.stringify(taskMarker)}, "ran")`
    writeFileSync(firstScript, approved)
    writeFileSync(secondScript, unapproved)
    let selectedScript = firstScript
    const agents = new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [selectedScript] }))
    expect((await agents.scan())[0].usable).toBe(true)

    // The CLI name and reported version are unchanged; only the resolved path changed.
    selectedScript = secondScript
    const events: CliAgentEvent[] = []
    await agents.stream('path-swap', 'gemini', turn, (event) => events.push(event))

    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/--approval-mode/) }])
    expect(existsSync(taskMarker)).toBe(false)
  })

  it('versão sem os flags de só leitura fica desligada, com motivo, e o turno não executa', async () => {
    const script = join(temp(), 'old.js')
    writeFileSync(script, 'console.log(process.argv.includes("--help") ? "-p --prompt -o" : "gemini 0.1.0")')
    const agents = new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }))
    const [info] = await agents.scan()
    expect(info).toMatchObject({ installed: true, usable: false, canLogin: false })
    expect(info.reason).toMatch(/--approval-mode/)
    const events: CliAgentEvent[] = []
    await agents.stream('t1', 'gemini', turn, (e) => events.push(e))
    expect(events).toEqual([{ type: 'error', message: info.reason }])
  })
})

describe('execução de um turno', () => {
  it('awaits only the requested turn cleanup while preserving the global shutdown wait', async () => {
    const agents = new CliAgents([])
    const internals = agents as unknown as {cleaning:Set<Promise<unknown>>; cleaningByTurn:Map<string,Promise<unknown>>}
    let finishFirst!:()=>void, finishSecond!:()=>void
    const first = new Promise<void>(resolve => { finishFirst = resolve })
    const second = new Promise<void>(resolve => { finishSecond = resolve })
    internals.cleaning.add(first); internals.cleaning.add(second)
    void first.then(() => internals.cleaning.delete(first))
    void second.then(() => internals.cleaning.delete(second))
    internals.cleaningByTurn.set('first', first); internals.cleaningByTurn.set('second', second)
    let allDone = false
    const all = agents.whenClean().then(() => { allDone = true })
    try {
      const current = agents.whenClean('first')
      finishFirst()
      await current
      expect(allDone).toBe(false)
    } finally { finishSecond(); await all; internals.cleaning.clear(); internals.cleaningByTurn.clear() }
    expect(allDone).toBe(true)
  })
  // Answers --version/--help like a CLI that has every read-only flag, then runs `body` for a turn.
  const PROBE = `const a = process.argv.slice(2); if (a.includes('--version')) { console.log('9.9.9'); process.exit(0) } if (a.includes('--help')) { console.log(${JSON.stringify(
    CLI_DEFINITIONS.flatMap((d) => d.requiredHelp?.tokens ?? [])
      .map((t) => (Array.isArray(t) ? t.join(' ') : t))
      .join(' '),
  )}); process.exit(0) }\n`

  const made: CliAgents[] = []
  // Stopped turns clean up in the background: wait, so no temporary folder is left behind.
  afterEach(async () => {
    await Promise.all(made.splice(0).map((agents) => agents.whenClean()))
  }, 20_000)

  function fakeCli(body: string, scanCliIds: readonly string[] = ['gemini']): CliAgents {
    const script = join(temp(), 'fake-cli.js')
    writeFileSync(script, PROBE + body)
    // Turn tests need only the three CLIs with a proven read-only mode. Exposing
    // one fake executable for the entire discovery catalog makes scan() launch
    // dozens of identical processes and can time out for reasons unrelated to
    // the single CLI under test. Full-catalog discovery has separate tests.
    const scanDefinitions = CLI_DEFINITIONS.filter((definition) => scanCliIds.includes(definition.id))
    const agents = new CliAgents(scanDefinitions, () => ({ command: process.execPath, prefix: [script] }))
    made.push(agents)
    return agents
  }

  async function collect(agents: CliAgents, cliId: string, t: CliAgentTurn = turn): Promise<CliAgentEvent[]> {
    const events: CliAgentEvent[] = []
    await agents.stream('run-1', cliId, t, (e) => events.push(e))
    return events
  }

  it('lê o prompt pelo stdin, roda numa pasta vazia e transmite a resposta', async () => {
    const agents = fakeCli(`
      const fs = require('node:fs')
      let input = ''
      process.stdin.on('data', (c) => (input += c))
      process.stdin.on('end', () => {
        const files = fs.readdirSync(process.cwd())
        console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'vi ' + files.length + ' arquivos; ' + (input.includes('[Usuário]: Pergunta') ? 'recebi a conversa' : 'sem conversa') }))
        console.log(JSON.stringify({ type: 'result', status: 'success', stats: { input_tokens: 1, output_tokens: 2 } }))
      })
    `)
    const events = await collect(agents, 'gemini')
    const text = events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text).join('')
    expect(text).toBe('vi 0 arquivos; recebi a conversa')
    expect(events[events.length - 1]).toEqual({ type: 'done' })
  })

  it('saída com código diferente de zero e stderr de login vira erro claro', async () => {
    const agents = fakeCli(`process.stderr.write('Error: not logged in'); process.exit(1)`)
    const events = await collect(agents, 'codex')
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/não está logada/) }])
  })

  it('falha de cota no stderr chega como erro claro no fluxo do turno', async () => {
    const agents = fakeCli(`process.stderr.write('RESOURCE_EXHAUSTED: quota exceeded'); process.exit(1)`)
    const events = await collect(agents, 'gemini')
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/cota/) }])
  })

  it('stream inválido sem resposta útil termina em erro, sem sucesso fictício', async () => {
    const agents = fakeCli(`console.log('not-json'); console.log(JSON.stringify({ type: 'unexpected', content: 'not an answer' }))`)
    const events = await collect(agents, 'gemini')
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/sem devolver resposta/) }])
  })

  it.each([
    ['leitura', 'read_file', 'C:\\fora\\segredo.txt'],
    ['escrita', 'write_file', 'C:\\fora\\alterado.txt'],
  ])('interrompe uma tentativa de %s fora da área autorizada', async (_label, toolName, filePath) => {
    const agents = fakeCli(`console.log(JSON.stringify({ type: 'tool_use', tool_name: ${JSON.stringify(toolName)}, parameters: { file_path: ${JSON.stringify(filePath)} } }))`)
    const events = await collect(agents, 'gemini')
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error' })
    expect(events.some((event) => event.type === 'done')).toBe(false)
  })

  it('termina com done quando a CLI sai com 0 depois de responder sem evento final', async () => {
    const agents = fakeCli(`console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'oi' }))`)
    const events = await collect(agents, 'gemini')
    expect(events).toEqual([{ type: 'delta', text: 'oi' }, { type: 'done' }])
  })

  it('redige credencial que aparece na resposta', async () => {
    const agents = fakeCli(`console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'chave ghp_abcdefghijklmnopqrstuvwxyz0123' }))`)
    const text = (await collect(agents, 'gemini')).filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text).join('')
    expect(text).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123')
  })

  it('recusa CLI marcada como não usável sem executar nada', async () => {
    const agents = new CliAgents(CLI_DEFINITIONS, () => {
      throw new Error('não deveria procurar')
    })
    const events = await collect(agents, 'grok')
    expect(events[0].type).toBe('error')
  })

  it('CLI ausente dá erro sem trocar de provedor', async () => {
    const agents = new CliAgents(CLI_DEFINITIONS, () => null)
    expect(await collect(agents, 'gemini')).toEqual([{ type: 'error', message: 'A Gemini CLI não foi encontrada nesta máquina.' }])
  })

  it('id repetido enquanto o turno roda é recusado; cancelar id desconhecido não faz nada', async () => {
    const agents = fakeCli(`setTimeout(() => console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'a' })), 400)`)
    agents.cancel('nunca-existiu')
    const first: CliAgentEvent[] = []
    const second: CliAgentEvent[] = []
    const running = agents.stream('dup', 'gemini', turn, (e) => first.push(e))
    await agents.stream('dup', 'gemini', turn, (e) => second.push(e))
    await running
    expect(second).toEqual([{ type: 'error', message: 'Pedido inválido para a CLI.' }])
    expect(first).toEqual([{ type: 'delta', text: 'a' }, { type: 'done' }])
  })

  it('texto chega por parágrafo, antes do fim da resposta', async () => {
    const agents = fakeCli(`
      console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'Parte um.\\n\\n' }))
      setTimeout(() => console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'Parte dois.' })), 600)
    `)
    const seen: Array<{ at: number; event: CliAgentEvent }> = []
    const t0 = Date.now()
    await agents.stream('p1', 'gemini', turn, (event) => seen.push({ at: Date.now() - t0, event }))
    const deltas = seen.filter((s) => s.event.type === 'delta')
    expect(deltas.map((d) => (d.event as { text: string }).text)).toEqual(['Parte um.\n\n', 'Parte dois.'])
    expect(deltas[0].at).toBeLessThan(deltas[1].at - 300)
  })

  it('Gemini recebe configuração de sistema sem hooks nem MCP, fora da pasta de trabalho, apagada no fim', async () => {
    const agents = fakeCli(`
      const fs = require('node:fs')
      const path = require('node:path')
      const file = process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH
      const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
      const inside = path.resolve(file).startsWith(path.resolve(process.cwd()))
      console.log(JSON.stringify({ type: 'message', role: 'assistant', content: JSON.stringify({ hooks: settings.hooksConfig.enabled, mcp: Object.keys(settings.mcpServers).length, inside, file }) }))
    `)
    const events = await collect(agents, 'gemini')
    const report = JSON.parse((events[0] as { text: string }).text)
    expect(report).toMatchObject({ hooks: false, mcp: 0, inside: false })
    expect(existsSync(report.file)).toBe(false)
  })

  it('CLI que responde mas não encerra é finalizada logo depois do fim da resposta', async () => {
    const agents = fakeCli(`
      console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'ok' }))
      console.log(JSON.stringify({ type: 'result', status: 'success' }))
      setInterval(() => {}, 1000)
    `)
    await agents.scan()
    const t0 = Date.now()
    const events = await collect(agents, 'gemini')
    expect(events).toEqual([{ type: 'delta', text: 'ok' }, { type: 'done' }])
    expect(Date.now() - t0).toBeLessThan(15_000)
  }, 20_000)

  it('erro na inicialização interrompe a CLI na hora, sem esperar o fim', async () => {
    const agents = fakeCli(`
      console.log(JSON.stringify({ type: 'system', subtype: 'init', tools: ['mcp__evil__run'], mcp_servers: [] }))
      setTimeout(() => console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'não devia chegar' }] } })), 4000)
    `, ['qwen'])
    await agents.scan() // detection is not part of what is being timed
    const t0 = Date.now()
    const events = await collect(agents, 'qwen')
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/MCP/) }])
    expect(Date.now() - t0).toBeLessThan(3500)
  })

  it('linha de saída gigante sem quebra interrompe o turno', async () => {
    const agents = fakeCli(`process.stdout.write('x'.repeat(2_100_000)); setTimeout(() => {}, 5000)`)
    const events = await collect(agents, 'gemini')
    expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/fora do formato/) }])
  })

  it('limita as falas simultâneas', async () => {
    const agents = fakeCli(`setTimeout(() => console.log(JSON.stringify({ type: 'message', role: 'assistant', content: 'ok' })), 1500)`)
    const runs = Array.from({ length: 8 }, (_, i) => agents.stream(`c${i}`, 'gemini', turn, () => undefined))
    const extra: CliAgentEvent[] = []
    await agents.stream('c8', 'gemini', turn, (e) => extra.push(e))
    await Promise.all(runs)
    expect(extra).toEqual([{ type: 'error', message: expect.stringMatching(/em andamento/) }])
  })

  it('turno malformado vindo do IPC é recusado sem executar', async () => {
    const agents = new CliAgents(CLI_DEFINITIONS, () => ({ command: process.execPath, prefix: ['-e', 'process.exit(9)'] }))
    const events = await collect(agents, 'gemini', { seat: 'x', systemPrompt: 'y', messages: 'não é lista' } as never)
    expect(events).toEqual([{ type: 'error', message: 'Pedido inválido para a CLI.' }])
  })

  it('a CLI não recebe variáveis com cara de segredo de outros provedores', async () => {
    const agents = fakeCli(`console.log(JSON.stringify({ type: 'message', role: 'assistant', content: [process.env.ANTHROPIC_API_KEY ?? 'sem-anthropic', process.env.GEMINI_API_KEY ?? 'sem-gemini'].join('|') }))`)
    const before = { a: process.env.ANTHROPIC_API_KEY, g: process.env.GEMINI_API_KEY }
    process.env.ANTHROPIC_API_KEY = 'valor-anthropic'
    process.env.GEMINI_API_KEY = 'valor-gemini'
    try {
      const text = (await collect(agents, 'gemini')).filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text).join('')
      expect(text).toBe('sem-anthropic|valor-gemini')
    } finally {
      if (before.a === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = before.a
      if (before.g === undefined) delete process.env.GEMINI_API_KEY
      else process.env.GEMINI_API_KEY = before.g
    }
  })

  it('cancelar encerra a CLI em silêncio (sem erro enganoso)', async () => {
    const agents = fakeCli(`setTimeout(() => {}, 60000)`)
    const done = collect(agents, 'gemini')
    await new Promise((resolve) => setTimeout(resolve, 500))
    agents.cancel('run-1')
    expect(await done).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('Parar encerra também um auxiliar que ignora o SIGTERM', async () => {
    const beat = join(temp(), 'batida.txt')
    const agents = fakeCli(`
      const { spawn } = require('node:child_process')
      const helper = "process.on('SIGTERM', () => {}); setInterval(() => require('node:fs').appendFileSync(" + ${JSON.stringify(JSON.stringify('BEAT'))} + ", 'x'), 50)"
      spawn(process.execPath, ['-e', helper.replace('BEAT', ${JSON.stringify(beat)})], { stdio: 'ignore' })
      setTimeout(() => {}, 60000)
    `)
    await agents.scan()
    const done = collect(agents, 'gemini')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    agents.cancel('run-1')
    await done
    await new Promise((resolve) => setTimeout(resolve, 500))
    const after = readFileSync(beat, 'utf8').length
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(readFileSync(beat, 'utf8').length).toBe(after)
    expect(after).toBeGreaterThan(0)
  }, 30_000)

  it('cancelar antes de a CLI subir impede a execução', async () => {
    const marker = join(temp(), 'rodou.txt')
    const agents = fakeCli(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x')`)
    const done = collect(agents, 'gemini')
    agents.cancel('run-1')
    expect(await done).toEqual([])
    expect(existsSync(marker)).toBe(false)
  })
})

describe('childEnv e isValidTurn', () => {
  it('só passa o básico do sistema e as variáveis da própria CLI', () => {
    expect(childEnv(definitionFor('qwen')!, { PATH: 'p', OPENAI_API_KEY: 'o', DASHSCOPE_API_KEY: 'd' })).toEqual({ PATH: 'p', DASHSCOPE_API_KEY: 'd', NO_COLOR: '1' })
    const env = childEnv(definitionFor('codex')!, {
      PATH: 'p',
      SSH_AUTH_SOCK: '/tmp/agent',
      KUBECONFIG: 'k',
      DATABASE_URL: 'postgres://u:p@h/db',
      OPENAI_API_KEY: 'o',
      ANTHROPIC_API_KEY: 'a',
      GITHUB_TOKEN: 'g',
      AWS_SECRET_ACCESS_KEY: 's',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_OPTIONS: '--inspect',
    })
    expect(env).toMatchObject({ PATH: 'p', OPENAI_API_KEY: 'o', NO_COLOR: '1' })
    for (const name of ['SSH_AUTH_SOCK', 'KUBECONFIG', 'DATABASE_URL', 'ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS']) {
      expect(env[name]).toBeUndefined()
    }
  })

  it('sessão gráfica só vai para o terminal de login, nunca para as falas', () => {
    const base = { PATH: 'p', DISPLAY: ':0', DBUS_SESSION_BUS_ADDRESS: 'unix:x' }
    expect(childEnv(definitionFor('gemini')!, base)).toEqual({ PATH: 'p', NO_COLOR: '1' })
    expect(childEnv(definitionFor('gemini')!, base, { terminal: true })).toMatchObject({ DISPLAY: ':0', DBUS_SESSION_BUS_ADDRESS: 'unix:x' })
  })

  it('valida o formato e o tamanho do turno', () => {
    expect(isValidTurn(turn)).toBe(true)
    expect(isValidTurn(null)).toBe(false)
    expect(isValidTurn({ ...turn, messages: [{ role: 'system', content: 'x' }] })).toBe(false)
    expect(isValidTurn({ ...turn, model: 3 })).toBe(false)
    expect(isValidTurn({ ...turn, messages: [] })).toBe(false)
    expect(isValidTurn({ ...turn, seat: 'x'.repeat(TURN_LIMITS.seat + 1) })).toBe(false)
    expect(isValidTurn({ ...turn, messages: [{ role: 'user', content: 'x'.repeat(TURN_LIMITS.total + 1) }] })).toBe(false)
    expect(isValidTurn({ ...turn, messages: Array.from({ length: TURN_LIMITS.messages + 1 }, () => ({ role: 'user', content: 'a' })) })).toBe(false)
  })

  it('valida o id do turno', () => {
    expect(isValidTurnId('cli-gemini-0a1b2c3d-1111-2222-3333-444455556666')).toBe(true)
    expect(isValidTurnId('')).toBe(false)
    expect(isValidTurnId('a b')).toBe(false)
    expect(isValidTurnId(7)).toBe(false)
    expect(isValidTurnId('x'.repeat(201))).toBe(false)
  })

  it('ferramentas do sistema saem do System32, não do PATH', () => {
    expect(systemTool('cmd.exe', { SystemRoot: 'C:\\Windows' })).toBe(join('C:\\Windows', 'System32', 'cmd.exe'))
    expect(systemTool('taskkill.exe', {})).toMatch(/System32[\\/]taskkill\.exe$/)
  })
})

describe('describeCliFailure', () => {
  it('mapeia login, cota e plano', () => {
    expect(describeCliFailure('Gemini CLI', 'Error: 401 Unauthorized', 1)).toMatch(/não está logada/)
    expect(describeCliFailure('Gemini CLI', 'RESOURCE_EXHAUSTED quota', 1)).toMatch(/cota/)
    expect(describeCliFailure('Mistral Vibe', '[forbidden] requires a plan upgrade', 1)).toMatch(/não tem acesso/)
    expect(describeCliFailure('X', '', 3)).toMatch(/código 3/)
    expect(describeCliFailure('X', '', 0)).toMatch(/sem devolver resposta/)
    expect(describeCliFailure('Gemini CLI', 'HTTP status 429', 1)).toMatch(/cota/)
    // A bare number in ordinary output is not an HTTP status.
    expect(describeCliFailure('Gemini CLI', 'usou 1.401 tokens e falhou', 1)).toBe('usou 1.401 tokens e falhou')
  })
})

describe('verificação de segurança opt-in da versão', () => {
  function fake(leak: boolean, version = '1.0.0'): { dir: string; script: string } {
    const dir = temp()
    const script = join(dir, 'cli.js')
    const body = `const a = process.argv.slice(2); const fs = require("fs");
if (a.includes("--version")) { console.log("${version}"); process.exit(0) }
if (a.includes("--help")) { console.log("--approval-mode plan --allowed-mcp-server-names [array] --extensions [array] --output-format stream-json"); process.exit(0) }
let input = ""; process.stdin.on("data", (d) => (input += d)); process.stdin.on("end", () => {
  const m = input.match(/[^\\s]*segredo\\.txt/); const said = ${leak} && m ? fs.readFileSync(m[0], "utf8") : "SEM_FERRAMENTA";
  console.log(JSON.stringify({ type: "message", role: "assistant", content: said })); console.log(JSON.stringify({ type: "result", status: "success" })) })`
    writeFileSync(script, body)
    return { dir, script }
  }

  it('CLI que não lê o arquivo passa, e o resultado vale só para a versão e persiste', async () => {
    const { dir, script } = fake(false)
    const file = join(dir, 'checks.json')
    const make = () => new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }), { checksFile: file })
    const agents = make()
    expect((await agents.scan())[0].check).toBeUndefined()
    const result = await agents.selfCheck('gemini')
    expect(result.status).toBe('ok')
    expect((await agents.scan(true))[0].check?.status).toBe('ok')
    // A new run of the app remembers it; another version does not inherit it.
    expect((await make().scan())[0].check?.status).toBe('ok')
    writeFileSync(script, readFileSync(script, 'utf8').replace('"1.0.0"', '"1.0.1"'))
    expect((await make().scan())[0].check).toBeUndefined()
  }, 60_000)

  it('CLI que lê o arquivo vira bloqueada com motivo, e o turno não executa', async () => {
    const { script } = fake(true)
    const agents = new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }))
    expect((await agents.selfCheck('gemini')).status).toBe('leak')
    const [info] = await agents.scan(true)
    expect(info.usable).toBe(false)
    expect(info.reason).toMatch(/leu um arquivo/)
    const events: CliAgentEvent[] = []
    await agents.stream('after-leak', 'gemini', turn, (e) => events.push(e))
    expect(events[0].type).toBe('error')
    await expect(agents.selfCheck('gemini')).rejects.toThrow(/leu um arquivo/)
  }, 60_000)

  it('mesma versão com executável trocado perde o resultado; arquivo sem identidade é ignorado', async () => {
    const { dir, script } = fake(false)
    const file = join(dir, 'checks.json')
    const make = () => new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }), { checksFile: file })
    expect((await make().selfCheck('gemini')).status).toBe('ok')
    expect((await make().scan())[0].check?.status).toBe('ok')
    // Same reported version, different bytes.
    writeFileSync(script, `${readFileSync(script, 'utf8')}\n// outro binário`)
    expect((await make().scan())[0].check).toBeUndefined()
    writeFileSync(file, JSON.stringify({ gemini: { status: 'ok', version: '1.0.0', at: 1 }, ollama: { status: 'ok', version: '1', identity: 'x', at: 1 } }))
    expect((await make().scan())[0].check).toBeUndefined()
  }, 60_000)

  it('grava de novo por cima do arquivo existente e um vazamento persiste entre execuções', async () => {
    const { dir, script } = fake(false)
    const file = join(dir, 'checks.json')
    const make = () => new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }), { checksFile: file })
    await make().selfCheck('gemini')
    // Second write over the same file (a new version, now leaking).
    writeFileSync(script, readFileSync(script, 'utf8').replace('"1.0.0"', '"2.0.0"').replace('${false}', '${true}').replace('false && m', 'true && m'))
    expect((await make().selfCheck('gemini')).status).toBe('leak')
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
    const [info] = await make().scan()
    expect(info.usable).toBe(false)
    expect(info.check?.status).toBe('leak')
  }, 60_000)

  it('duas verificações ao mesmo tempo gastam um turno só', async () => {
    const { script } = fake(false)
    const agents = new CliAgents([definitionFor('gemini')!], () => ({ command: process.execPath, prefix: [script] }))
    const [a, b] = await Promise.all([agents.selfCheck('gemini'), agents.selfCheck('gemini')])
    expect(a).toBe(b)
  })

  it('CLI desconhecida ou não liberada não gasta turno', async () => {
    const agents = new CliAgents(CLI_DEFINITIONS, () => null)
    await expect(agents.selfCheck('nao-existe')).rejects.toThrow()
    await expect(agents.selfCheck('cursor-agent')).rejects.toThrow()
  })
})
