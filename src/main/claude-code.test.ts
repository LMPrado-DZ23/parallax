import { describe, expect, it } from 'vitest'
import {
  buildStdin,
  buildTurnArgs,
  describeClaudeFailure,
  parseClaudeLine,
  resolveClaude,
  type ClaudeTurn,
} from './claude-code'

const turn: ClaudeTurn = {
  seat: 'Claude Opus',
  systemPrompt: 'Você é um crítico.',
  model: 'claude-opus-5-5',
  messages: [
    { role: 'user', content: 'Pergunta' },
    { role: 'assistant', content: 'Resposta anterior' }
  ]
}

describe('buildTurnArgs', () => {
  it('não usa shell, desliga ferramentas, MCP e persistência de sessão', () => {
    const args = buildTurnArgs(turn)
    expect(args[0]).toBe('-p')
    expect(args).toContain('--output-format')
    expect(args[args.indexOf('--output-format') + 1]).toBe('stream-json')
    expect(args).toContain('--include-partial-messages')
    // Hooks/plugins/CLAUDE.md do usuário não podem rodar nem entrar na resposta.
    expect(args).toContain('--safe-mode')
    expect(args.indexOf('--safe-mode')).toBeLessThan(args.indexOf('--tools'))
    expect(args).toContain('--tools')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
    expect(args).toContain('--no-session-persistence')
    expect(args[args.indexOf('--system-prompt') + 1]).toBe('Você é um crítico.')
    expect(args[args.indexOf('--model') + 1]).toBe('claude-opus-5-5')
    // --bare ignora o OAuth: nunca deve aparecer.
    expect(args).not.toContain('--bare')
  })

  it('omite --model quando o assento não fixa um', () => {
    const args = buildTurnArgs({ ...turn, model: undefined })
    expect(args).not.toContain('--model')
  })
})

describe('buildStdin', () => {
  it('monta o histórico com o nome do assento e o usuário', () => {
    expect(buildStdin(turn)).toBe('[Usuário]: Pergunta\n\n[Claude Opus]: Resposta anterior')
  })
})

describe('parseClaudeLine', () => {
  it('lê system/init com a fonte de consumo', () => {
    const line = JSON.stringify({
      type: 'system',
      subtype: 'init',
      model: 'claude-opus-5-5',
      apiKeySource: 'NONE',
      session_id: 's1'
    })
    expect(parseClaudeLine(line)).toEqual([
      { type: 'init', model: 'claude-opus-5-5', apiKeySource: 'NONE' }
    ])
  })

  it('não repassa session_id nem fonte desconhecida do CLI', () => {
    const line = JSON.stringify({
      type: 'system',
      subtype: 'init',
      model: 'claude-opus-5-5',
      apiKeySource: 'sk-live-secret-value-123456',
      session_id: 'segredo-na-sessao'
    })
    const events = parseClaudeLine(line)
    expect(events).toEqual([{ type: 'init', model: 'claude-opus-5-5', apiKeySource: 'OTHER' }])
    expect(JSON.stringify(events)).not.toContain('segredo-na-sessao')
    expect(JSON.stringify(events)).not.toContain('sk-live')
  })

  it('converte text_delta e thinking_delta', () => {
    const text = JSON.stringify({
      type: 'stream_event',
      event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Olá' } }
    })
    const thinking = JSON.stringify({
      type: 'stream_event',
      event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hmm' } }
    })
    expect(parseClaudeLine(text)).toEqual([{ type: 'delta', text: 'Olá' }])
    expect(parseClaudeLine(thinking)).toEqual([{ type: 'reasoning', text: 'hmm' }])
  })

  it('lê o result: usage, done e erro', () => {
    const ok = JSON.stringify({
      type: 'result',
      usage: { input_tokens: 12, output_tokens: 3 },
      stop_reason: 'end_turn',
      is_error: false
    })
    expect(parseClaudeLine(ok)).toEqual([
      { type: 'usage', input: 12, output: 3 },
      { type: 'done', stopReason: 'end_turn' }
    ])
    const err = JSON.stringify({ type: 'result', is_error: true, result: 'modelo indisponível' })
    expect(parseClaudeLine(err)).toEqual([{ type: 'error', message: 'modelo indisponível' }])
  })

  it('ignora linha inválida e evento desconhecido', () => {
    expect(parseClaudeLine('não é json')).toEqual([])
    expect(parseClaudeLine('')).toEqual([])
    expect(parseClaudeLine(JSON.stringify({ type: 'assistant' }))).toEqual([])
  })
})

describe('describeClaudeFailure', () => {
  it('traduz os erros do CLI', () => {
    expect(describeClaudeFailure('Not logged in. Please run /login', 1)).toMatch(/não está logado/)
    expect(describeClaudeFailure('usage limit reached', 1)).toMatch(/Limite do seu plano/)
    expect(describeClaudeFailure('model not found', 1)).toMatch(/não está disponível/)
    expect(describeClaudeFailure('boom', 2)).toMatch(/boom/)
    expect(describeClaudeFailure('', null)).toMatch(/código desconhecido/)
  })

  it('explica a precedência da chave de API sobre o login', () => {
    const stderr =
      '⚠ claude.ai connectors are disabled because ANTHROPIC_API_KEY or another auth source is set and takes precedence over your claude.ai login'
    expect(describeClaudeFailure(stderr, null)).toMatch(/precedência/)
    expect(describeClaudeFailure(stderr, null)).toMatch(/claude auth login/)
  })
})

describe('resolveClaude', () => {
  it('usa PARALLAX_CLAUDE_PATH quando aponta para um arquivo real', () => {
    const detection = resolveClaude({ PARALLAX_CLAUDE_PATH: process.execPath } as NodeJS.ProcessEnv)
    expect(detection).toEqual({ path: process.execPath, via: 'env' })
  })

  it('devolve null quando não há binário nem env', () => {
    expect(resolveClaude({ PATH: '' } as NodeJS.ProcessEnv)).toBeNull()
  })
})
