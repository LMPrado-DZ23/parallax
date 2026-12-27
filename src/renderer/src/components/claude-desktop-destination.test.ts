import { describe, expect, it, vi } from 'vitest'
import { activateClaudeDesktop, changeClaudeDesktop, claudeDesktopLabel, findClaudeDesktopTarget, type ClaudeDesktopApi } from './claude-desktop-destination'

const target = { id: 'claude_desktop', installed: true, connected: false, gateway_running: true }

function makeApi(): ClaudeDesktopApi {
  return { desktopTargets: vi.fn().mockResolvedValue([target]),
    connectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
    disconnectDesktopTarget: vi.fn().mockResolvedValue({ ok: true }),
    activateDesktopTarget: vi.fn().mockResolvedValue({ ok: true }) }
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
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true, mode: 'bridge' }])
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

  it('confirma os modos somente com o estado correspondente', async () => {
    const api = makeApi()
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true, mode: 'bridge' }])
    expect((await activateClaudeDesktop(api, 'bridge')).outcome).toBe('confirmed')
    expect(api.activateDesktopTarget).toHaveBeenCalledExactlyOnceWith('claude_desktop', 'bridge')
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, mode: 'original' }])
    expect((await activateClaudeDesktop(api, 'original')).outcome).toBe('confirmed')
  })

  it('não confunde gateway externo com modo original restaurado', async () => {
    const api = makeApi()
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, mode: 'external' }])
    expect(claudeDesktopLabel(findClaudeDesktopTarget([{ ...target, mode: 'external' }]))).toBe('Gateway externo configurado')
    expect((await activateClaudeDesktop(api, 'original')).outcome).toBe('uncertain')
    expect((await changeClaudeDesktop(api, 'disconnect')).outcome).toBe('uncertain')
    expect(findClaudeDesktopTarget([{ ...target, mode: 'invalid' }])).toBeUndefined()
  })

  it('reconcilia ativação cancelada ou com resposta perdida sem repetir', async () => {
    const api = makeApi()
    vi.mocked(api.activateDesktopTarget).mockResolvedValueOnce({ ok: false, canceled: true })
      .mockRejectedValueOnce(new Error('ack lost'))
    expect((await activateClaudeDesktop(api, 'bridge')).outcome).toBe('cancelled')
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true, mode: 'bridge' }])
    expect((await activateClaudeDesktop(api, 'bridge')).outcome).toBe('uncertain')
    expect(api.activateDesktopTarget).toHaveBeenCalledTimes(2)
    expect(api.desktopTargets).toHaveBeenCalledTimes(2)
  })

  it('preserva a falha de ativação e exige nova leitura se a consulta falhar', async () => {
    const api = makeApi()
    vi.mocked(api.activateDesktopTarget).mockResolvedValue({ ok: false, error: 'Falha no provedor' })
    vi.mocked(api.desktopTargets).mockRejectedValue(new Error('offline'))
    expect(await activateClaudeDesktop(api, 'bridge')).toEqual({ target: undefined, error: 'Falha no provedor', outcome: 'uncertain' })
  })

  it.each(['disconnect', 'activate'] as const)('informa gateway externo observado após %s sem afirmar restauração exata', async (action) => {
    const api = makeApi()
    vi.mocked(api.desktopTargets)
      .mockResolvedValueOnce([{ ...target, connected: true, mode: 'bridge' }])
      .mockResolvedValueOnce([{ ...target, mode: 'external' }])
    const result = action === 'disconnect' ? await changeClaudeDesktop(api, 'disconnect') : await activateClaudeDesktop(api, 'original')
    expect(result.outcome).toBe('external-observed')
    expect(api.desktopTargets).toHaveBeenCalledTimes(2)
  })

  it.each(['missing-before', 'already-external', 'missing-mode', 'lost-ack', 'failed-read'] as const)(
    'não confirma restauração externa sem evidência suficiente: %s', async (scenario) => {
      const api = makeApi()
      const before = scenario === 'missing-before' ? [] : [{ ...target, connected: scenario !== 'already-external', mode: scenario === 'already-external' ? 'external' : 'bridge' }]
      vi.mocked(api.desktopTargets).mockResolvedValueOnce(before)
      if (scenario === 'failed-read') vi.mocked(api.desktopTargets).mockRejectedValueOnce(new Error('offline'))
      else vi.mocked(api.desktopTargets).mockResolvedValueOnce([{ ...target, ...(scenario === 'missing-mode' ? {} : { mode: 'external' }) }])
      if (scenario === 'lost-ack') vi.mocked(api.disconnectDesktopTarget).mockRejectedValueOnce(new Error('ack lost'))
      expect((await changeClaudeDesktop(api, 'disconnect')).outcome).toBe('uncertain')
      expect(api.disconnectDesktopTarget).toHaveBeenCalledOnce()
    },
  )

  it('exige modo explícito para confirmar conexão ou desconexão', async () => {
    const api = makeApi()
    vi.mocked(api.desktopTargets).mockResolvedValue([{ ...target, connected: true }])
    expect((await changeClaudeDesktop(api, 'connect')).outcome).toBe('uncertain')
    vi.mocked(api.desktopTargets).mockResolvedValue([target])
    expect((await changeClaudeDesktop(api, 'disconnect')).outcome).toBe('uncertain')
  })
})
