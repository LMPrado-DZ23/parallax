import { describe, expect, it, vi } from 'vitest'
import { changeClaudeDesktop, claudeDesktopLabel, findClaudeDesktopTarget, type ClaudeDesktopApi } from './claude-desktop-destination'

const target = { id: 'claude_desktop', installed: true, connected: false, gateway_running: true }

function makeApi(): ClaudeDesktopApi {
  return { desktopTargets: vi.fn().mockResolvedValue([target]),
    connectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
    disconnectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }) }
}

describe('destino Claude Desktop', () => {
  it('recusa dados ausentes, inválidos ou duplicados', () => {
    expect(findClaudeDesktopTarget([])).toBeUndefined()
    expect(findClaudeDesktopTarget([target, target])).toBeUndefined()
    expect(findClaudeDesktopTarget([{ ...target, connected: 'yes' }])).toBeUndefined()
    expect(claudeDesktopLabel()).toBe('Estado não confirmado')
  })

  it('distingue configuração e gateway em execução', () => {
    expect(claudeDesktopLabel(findClaudeDesktopTarget([{ ...target, connected: true, gateway_running: false }]))).toBe('Configurado · gateway parado')
    expect(claudeDesktopLabel(findClaudeDesktopTarget([{ ...target, installed: null }]))).toBe('Instalação não confirmada')
  })

  it('confirma conexão apenas após leitura do estado', async () => {
    const api = makeApi()
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true }])
    expect((await changeClaudeDesktop(api, 'connect')).outcome).toBe('confirmed')
    expect(api.connectDesktopTarget).toHaveBeenCalledExactlyOnceWith('claude_desktop')
    expect(api.desktopTargets).toHaveBeenCalledOnce()
  })

  it('trata cancelamento sem repetir a operação', async () => {
    const api = makeApi()
    vi.mocked(api.disconnectDesktopTarget).mockResolvedValue({ ok: false, canceled: true })
    expect((await changeClaudeDesktop(api, 'disconnect')).outcome).toBe('cancelled')
    expect(api.disconnectDesktopTarget).toHaveBeenCalledOnce()
  })

  it('mantém incerteza quando a resposta ou a leitura falha', async () => {
    const api = makeApi()
    vi.mocked(api.connectDesktopTarget).mockRejectedValue(new Error('ack lost'))
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true }])
    expect((await changeClaudeDesktop(api, 'connect')).outcome).toBe('uncertain')
    vi.mocked(api.desktopTargets).mockRejectedValue(new Error('unavailable'))
    expect(await changeClaudeDesktop(api, 'disconnect')).toEqual({ target: undefined, outcome: 'uncertain' })
  })

  it('não confirma uma escrita cujo estado observado diverge', async () => {
    expect((await changeClaudeDesktop(makeApi(), 'connect')).outcome).toBe('uncertain')
  })
})
