import { useEffect, useState } from 'react'
import type { ClaudeCodeStatus } from '../../../../shared/bridge'
import { bridge } from '../../lib/platform'
import type { ProviderConfig } from '../../lib/types'
import { useStore } from '../../store'
import { Button, SettingRow, cn } from '../ui'

/** What the seat actually consumes: the subscription or an API key in the environment. */
function sourceLabel(status: ClaudeCodeStatus): string {
  if (status.authMethod === 'api_key') {
    return status.apiKeySource ? `Chave de API (${status.apiKeySource})` : 'Chave de API'
  }
  if (status.authMethod === 'claudeai' || status.authMethod === 'oauth_token') return 'Assinatura Claude'
  return status.authMethod ?? 'desconhecida'
}

export function ClaudeCodeEditor({ provider }: { provider: ProviderConfig }) {
  const updateProvider = useStore((s) => s.updateProvider)
  const [status, setStatus] = useState<ClaudeCodeStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const api = bridge?.claudeCode

  const load = () => {
    if (!api) return
    void api
      .status()
      .then(setStatus)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!api) {
    return (
      <SettingRow title="Claude — sua assinatura" description="Este provedor roda o Claude Code instalado nesta máquina; não funciona na versão web.">
        <span className="text-xs text-muted">Indisponível aqui</span>
      </SettingRow>
    )
  }

  const login = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.login()
      // The user finishes in the terminal; the card refreshes when they come back.
      setTimeout(load, 4000)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    updateProvider(provider.id, { enabled: false })
  }

  const logout = async () => {
    if (!window.confirm('Sair do Claude Code? Isso desloga o CLI inteiro nesta máquina, não só o Parallax.')) return
    setBusy(true)
    try {
      await api.logout()
      setTimeout(load, 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const installed = status?.installed === true
  const loggedIn = status?.loggedIn === true
  const usingKey = status?.authMethod === 'api_key'

  return (
    <div className="space-y-3">
      <SettingRow
        title="Claude Code nesta máquina"
        description={
          installed
            ? `Versão ${status?.version ?? '?'} · login ${loggedIn ? 'ativo' : 'ausente'} · fonte: ${sourceLabel(status!)}`
            : (status?.error ?? 'Procurando o Claude Code instalado…')
        }
      >
        <div className="flex items-center gap-2">
          <span
            className={cn('inline-flex size-2 rounded-full', installed && loggedIn ? 'bg-ok' : 'bg-line')}
            aria-hidden="true"
          />
          <span className="text-xs text-muted">{installed ? (loggedIn ? 'Pronto' : 'Sem login') : 'Não instalado'}</span>
          <Button size="sm" variant="primary" onClick={() => void login()} disabled={busy || !installed}>
            {busy ? 'Abrindo…' : loggedIn ? 'Reconectar' : 'Conectar'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void logout()} disabled={busy || !loggedIn}>
            Sair do Claude Code
          </Button>
        </div>
      </SettingRow>

      <p className="text-xs leading-relaxed text-subtle">
        O Parallax executa o binário do Claude Code que já está instalado, com ferramentas e MCP desligados e sem gravar sessão. Ele não
        lê, guarda nem intermedeia o login: a autenticação acontece no fluxo oficial da Anthropic, no terminal.
      </p>

      {usingKey && (
        <p className="text-xs leading-relaxed text-warn">
          Este Claude Code está usando uma chave de API ({status?.apiKeySource ?? 'variável de ambiente'}), não a sua assinatura. Para usar
          o plano, remova a chave do ambiente do Claude Code e rode <code>claude auth logout</code> seguido de <code>claude auth login</code>.
        </p>
      )}

      {error && <p className="text-xs text-danger">{error}</p>}

      {provider.enabled ? (
        <div className="flex justify-end">
          <Button size="sm" variant="danger" onClick={() => void disconnect()}>
            Desativar no Parallax
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted">Desativado no Parallax. O Claude Code continua logado na máquina.</p>
      )}
    </div>
  )
}
