import { useEffect, useState } from 'react'
import type { OAuthConnectionInfo } from '../../../../shared/bridge'
import { bridge } from '../../lib/platform'
import { adapterFor } from '../../lib/providers'
import type { ProviderConfig } from '../../lib/types'
import { useStore } from '../../store'
import { Button, SettingRow, cn } from '../ui'

/**
 * Official account connection for a provider (Connect / Reconnect /
 * Disconnect). Shown only when the main process knows a connector for it; a
 * connector that needs an external step says so instead of pretending.
 */
export function OAuthSection({ provider }: { provider: ProviderConfig }) {
  const updateProvider = useStore((s) => s.updateProvider)
  const setProviderModels = useStore((s) => s.setProviderModels)
  const [info, setInfo] = useState<OAuthConnectionInfo | null>(null)
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<number | null>(null)
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null)
  const connectorId = provider.presetId ?? provider.id
  const available = !!bridge?.oauth

  useEffect(() => {
    let alive = true
    if (!available) return
    void bridge!.oauth!.list().then((list) => {
      if (!alive) return
      const found = list.find((c) => c.providerId === connectorId) ?? null
      setInfo(found)
      // Keep the provider's flag in sync with the credential that actually exists.
      if (found && found.connected !== !!provider.oauth) updateProvider(provider.id, { oauth: found.connected })
    })
    return () => {
      alive = false
    }
    // provider.oauth is only read for the initial sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectorId, available])

  if (!available || !info) return null

  const connect = async () => {
    setBusy('connect')
    setError(null)
    try {
      const result = await bridge!.oauth!.connect(connectorId)
      if (result.status === 'connected') {
        setInfo(result.info)
        updateProvider(provider.id, { oauth: true })
        if (result.switchedFrom) {
          setNotice({
            text: `Conta trocada: antes ${result.switchedFrom}, agora ${result.info.account ?? result.info.label}.`,
          })
        }
        // The connected account already authorizes the catalog: bring the models
        // into the picker without asking for a key.
        try {
          const models = await adapterFor(provider.kind).listModels({ ...provider, oauth: true })
          setProviderModels(provider.id, models)
          setImported(models.length)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
      } else if (result.status === 'error') {
        setError(result.message)
      } else if (result.status === 'declined') {
        setError('Autorização recusada no navegador.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
      void bridge!.oauth!.list().then((list) => {
        const found = list.find((c) => c.providerId === connectorId)
        if (found) setInfo(found)
      })
    }
  }

  const disconnect = async () => {
    setBusy('disconnect')
    setError(null)
    setNotice(null)
    try {
      const result = await bridge!.oauth!.disconnect(connectorId)
      updateProvider(provider.id, { oauth: false })
      if (result.revokeUrl) {
        setNotice({
          text: 'Conexão removida. A chave criada continua ativa na sua conta até você revogá-la:',
          url: result.revokeUrl
        })
      } else if (!result.revoked) {
        setNotice({ text: 'Conexão removida do Parallax. O login original continua válido no provedor.' })
      }
      const list = await bridge!.oauth!.list()
      const found = list.find((c) => c.providerId === connectorId)
      if (found) setInfo(found)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingRow
      title={`Conexão oficial · ${info.label}`}
      description={
        info.connected
          ? [
              info.account ? `Conta: ${info.account}` : 'Conta conectada',
              info.source ? `Fonte de consumo: ${info.source}` : null,
              typeof info.usage === 'number'
                ? `Uso: US$ ${info.usage.toFixed(2)}${typeof info.limit === 'number' ? ` de US$ ${info.limit.toFixed(2)}` : ' (sem limite)'}`
                : null,
              info.scopes.length ? `Escopos: ${info.scopes.join(', ')}` : null
            ]
              .filter(Boolean)
              .join(' · ')
          : (info.blockedReason ?? info.hint ?? 'Conecte sua conta sem criar ou colar uma chave.')
      }
    >
      <div className="flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex size-2 rounded-full',
                info.connected ? 'bg-ok' : info.needsSignIn ? 'bg-danger' : info.ready ? 'bg-warn' : 'bg-line',
              )}
              aria-hidden="true"
            />
            <span className="text-xs text-muted">
              {info.connected
                ? `Conectado${imported ? ` · ${imported} modelos` : ''}`
                : info.needsSignIn
                  ? 'Sessão expirada'
                  : info.ready
                    ? 'Não conectado'
                    : 'Indisponível'}
            </span>
            {info.connected ? (
              <>
                <Button size="sm" onClick={() => void connect()} disabled={busy !== null}>
                  {busy === 'connect' ? 'Reconectando…' : 'Reconectar'}
                </Button>
                <Button size="sm" variant="danger" onClick={() => void disconnect()} disabled={busy !== null}>
                  {busy === 'disconnect' ? 'Desconectando…' : 'Desconectar'}
                </Button>
              </>
            ) : info.needsSignIn ? (
              <>
                <Button size="sm" variant="primary" onClick={() => void connect()} disabled={busy !== null}>
                  {busy === 'connect' ? 'Aguardando o navegador…' : 'Reconectar'}
                </Button>
                <Button size="sm" variant="danger" onClick={() => void disconnect()} disabled={busy !== null}>
                  Desconectar
                </Button>
              </>
            ) : (
            <Button size="sm" variant="primary" onClick={() => void connect()} disabled={busy !== null || !info.ready}>
              {busy === 'connect' ? 'Aguardando o navegador…' : 'Conectar'}
            </Button>
          )}
        </div>
        {error && <p className="max-w-[26rem] text-right text-xs text-danger">{error}</p>}
        {!error && info.lastError && <p className="max-w-[26rem] text-right text-xs text-danger">{info.lastError}</p>}
        {notice && (
          <p className="max-w-[26rem] text-right text-xs text-muted">
            {notice.text}{' '}
            {notice.url && (
              <button type="button" className="text-accent hover:underline" onClick={() => void bridge!.openExternal(notice.url!)}>
                abrir página da chave
              </button>
            )}
          </p>
        )}
      </div>
    </SettingRow>
  )
}
