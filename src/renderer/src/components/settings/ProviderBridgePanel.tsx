import { useEffect, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { bridge, runtime } from '../../lib/platform'
import { useStore } from '../../store'
import { Button, SettingRow, inputClass } from '../ui'
import type { ProviderBridgeMethod } from '../../../../shared/bridge'

type BridgeProvider = {
  name: string
  base_url: string
  auth_type: string
  protocol: string
  models: Array<{ id: string; label: string }>
  auth?: { connected?: boolean; configured?: boolean; status?: string; source?: string }
}
type BridgeState = { providers: BridgeProvider[]; active_model: string; models: Array<{ value: string; label: string }> }
type BridgeCatalogEntry = { id: string; label: string; kind: string; source?: string; description?: string; base_url?: string; protocol?: string; models?: string }
type DesktopTarget = { id: 'claude_code' | 'claude_desktop' | 'codex'; name: string; desc: string; protocol: string; installed: boolean | null; profile_found?: boolean; connected: boolean; gateway_running: boolean }

function useBridgeCall() {
  return async <T,>(method: ProviderBridgeMethod, ...args: unknown[]): Promise<T> => {
    if (!bridge?.providerBridge) throw new Error('O gateway local só está disponível no aplicativo desktop Parallax.')
    return await bridge.providerBridge.call(method, ...args) as T
  }
}

export function ProviderBridgePanel() {
  const call = useBridgeCall()
  const parallaxProvider = useStore((s) => s.providers.find((provider) => provider.presetId === 'ai-bridge-gateway'))
  const addParallaxProvider = useStore((s) => s.addProvider)
  const updateProvider = useStore((s) => s.updateProvider)
  const removeParallaxProvider = useStore((s) => s.removeProvider)
  const refreshKeys = useStore((s) => s.refreshKeys)
  const [state, setState] = useState<BridgeState | null>(null)
  const [catalog, setCatalog] = useState<BridgeCatalogEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState('')
  const [gatewayUrl, setGatewayUrl] = useState('')
  const [oauthPending, setOauthPending] = useState<string[]>([])
  const [desktopTargets, setDesktopTargets] = useState<DesktopTarget[]>([])

  const refresh = async () => {
    setBusy(true)
    setError('')
    try {
      const [nextState, nextCatalog, nextTargets] = await Promise.all([
        call<{ ok: boolean } & BridgeState>('state'),
        call<{ catalog: BridgeCatalogEntry[] }>('catalog'),
        runtime === 'desktop' ? bridge?.providerBridge?.desktopTargets() : Promise.resolve([]),
      ])
      setState(nextState)
      setCatalog(nextCatalog.catalog)
      setDesktopTargets((nextTargets ?? []) as DesktopTarget[])
      setOauthPending((current) => current.filter((name) => !nextState.providers.some((provider) => provider.name === name && provider.auth?.connected)))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível iniciar o gateway local.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  const addProvider = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await call<{ ok: boolean; error?: string }>('add_provider', {
        name, base_url: baseUrl, api_key: apiKey, models_raw: models,
        auth: { kind: 'api_key' }, protocol: 'chat', env_key: '',
      })
      if (!result.ok) throw new Error(result.error || 'O gateway recusou a configuração.')
      setName(''); setBaseUrl(''); setApiKey(''); setModels(''); setShowForm(false)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o provedor.')
    } finally {
      setBusy(false)
    }
  }

  const removeProvider = async (provider: BridgeProvider) => {
    if (!window.confirm(`Remover ${provider.name} do gateway local?`)) return
    setBusy(true)
    try {
      await call('remove_provider', provider.name)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível remover o provedor.')
    } finally {
      setBusy(false)
    }
  }

  const addOAuthProfile = async (entry: BridgeCatalogEntry) => {
    setBusy(true); setError('')
    try {
      const result = await call<{ ok: boolean; name?: string; error?: string }>('add_oauth_provider', entry.id)
      if (!result.ok) throw new Error(result.error || 'Não foi possível criar o perfil OAuth.')
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível criar o perfil OAuth.')
    } finally { setBusy(false) }
  }

  const beginOAuth = async (provider: BridgeProvider) => {
    setBusy(true); setError('')
    try {
      const result = await bridge?.providerBridge?.beginOAuth(provider.name)
      if (!result?.ok) throw new Error('O login OAuth não foi iniciado.')
      setOauthPending((current) => current.includes(provider.name) ? current : [...current, provider.name])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível abrir o login OAuth.')
    } finally { setBusy(false) }
  }

  const cancelOAuth = async (provider: BridgeProvider) => {
    setBusy(true)
    try {
      await bridge?.providerBridge?.cancelOAuth(provider.name)
      setOauthPending((current) => current.filter((name) => name !== provider.name))
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível cancelar o login OAuth.')
    } finally { setBusy(false) }
  }

  const connectForChat = async () => {
    setBusy(true)
    setError('')
    try {
      const endpoint = await bridge?.providerBridge?.startProxy()
      if (!endpoint) throw new Error('O serviço do gateway não está disponível.')
      const current = await call<BridgeState>('state')
      if (!current.models.length) throw new Error('Configure primeiro um endpoint API e pelo menos um modelo no gateway local.')
      const id = parallaxProvider?.id ?? addParallaxProvider('ai-bridge-gateway')
      updateProvider(id, {
        name: 'Gateway local Parallax',
        baseUrl: endpoint.baseUrl,
        enabled: true,
        models: current.models.map((model) => ({ id: model.value, label: model.label, custom: true })),
      })
      await refreshKeys()
      setGatewayUrl(endpoint.baseUrl)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível conectar o gateway ao Parallax.')
    } finally {
      setBusy(false)
    }
  }

  const disconnectFromChat = async () => {
    if (!parallaxProvider) return
    if (!window.confirm('Desconectar os modelos do gateway das conversas Parallax? Os perfis e chaves serão mantidos.')) return
    setBusy(true)
    try {
      removeParallaxProvider(parallaxProvider.id)
      const targets = await bridge?.providerBridge?.desktopTargets() ?? []
      if (!(targets as DesktopTarget[]).some((target) => target.connected)) await bridge?.providerBridge?.stopProxy()
      setGatewayUrl('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível desconectar o gateway local.')
    } finally {
      setBusy(false)
    }
  }

  const setDesktopTargetConnection = async (target: DesktopTarget, connect: boolean) => {
    setBusy(true)
    setError('')
    try {
      const result = connect
        ? await bridge?.providerBridge?.connectDesktopTarget(target.id)
        : await bridge?.providerBridge?.disconnectDesktopTarget(target.id)
      if (!result?.ok && !result?.canceled) throw new Error('A operação do aplicativo de destino falhou.')
      if (result?.ok) {
        if (!connect && !parallaxProvider) {
          const remaining = await bridge?.providerBridge?.desktopTargets() ?? []
          if (!(remaining as DesktopTarget[]).some((item) => item.connected)) await bridge?.providerBridge?.stopProxy()
        }
        await refresh()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível atualizar a conexão do aplicativo.')
    } finally { setBusy(false) }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Gateway de compatibilidade</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">Conecte provedores por API ou OAuth e use seus modelos nas conversas do Parallax.</p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={() => void refresh()}><RefreshCw className="size-4" /> Atualizar</Button>
      </header>

      {runtime !== 'desktop' && <p className="rounded-lg border border-line bg-sidebar p-3 text-sm text-muted">O serviço local requer o aplicativo desktop Parallax.</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {busy && !state && <p role="status" className="text-sm text-muted">Conectando ao serviço local…</p>}

      {state && (
        <>
          <SettingRow title="Modelos do gateway" description={state.active_model ? `Modelo ativo: ${state.active_model}` : 'Nenhum modelo do gateway está ativo.'}>
            <span className="text-sm text-muted">{state.providers.length} perfis · {state.models.length} modelos</span>
          </SettingRow>
          <div className="divide-y divide-line rounded-xl border border-line">
            {state.providers.length === 0 && <p className="p-4 text-sm text-muted">Nenhum perfil de inferência configurado.</p>}
            {state.providers.map((provider) => (
              <article key={provider.name} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-medium">{provider.name}</h3>
                  <p className="mt-1 truncate text-xs text-subtle">{provider.base_url} · {provider.protocol} · {provider.models.length} modelos</p>
                </div>
                <span className="rounded-md bg-hover px-2 py-1 text-xs text-muted">{provider.auth_type === 'oauth' ? (provider.auth?.connected ? 'OAuth conectado' : 'OAuth desconectado') : 'API'}</span>
                {provider.auth_type === 'oauth' && provider.auth?.connected !== true && !oauthPending.includes(provider.name) && <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void beginOAuth(provider)}>Entrar</Button>}
                {provider.auth_type === 'oauth' && oauthPending.includes(provider.name) && <><Button variant="secondary" disabled={busy} onClick={() => void refresh()}>Verificar login</Button><Button variant="secondary" disabled={busy} onClick={() => void cancelOAuth(provider)}>Cancelar login</Button></>}
                <button type="button" aria-label={`Remover ${provider.name}`} className="rounded p-2 text-muted hover:bg-hover hover:text-danger" disabled={busy} onClick={() => void removeProvider(provider)}><Trash2 className="size-4" /></button>
              </article>
            ))}
          </div>
          <div className="rounded-lg border border-line bg-sidebar p-3 text-xs leading-relaxed text-muted">
            Os logins OAuth disponíveis iniciam fluxo PKCE no navegador e guardam credenciais no armazenamento isolado do Parallax. Nenhuma sessão CLI existente é lida ou reutilizada automaticamente.
          </div>
          <div className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-medium">Usar estes modelos nas conversas Parallax</h3>
                <p className="mt-1 text-xs text-muted">O token temporário fica no processo principal e no ambiente privado do serviço; não é mostrado nem guardado no perfil.</p>
                {gatewayUrl && <p className="mt-1 text-xs text-ok">Conectado ao endpoint {gatewayUrl}</p>}
              </div>
              <Button disabled={busy || runtime !== 'desktop' || !state.models.length} onClick={() => void connectForChat()}>
                Conectar modelos ao Parallax
              </Button>
              {parallaxProvider && <Button variant="secondary" disabled={busy} onClick={() => void disconnectFromChat()}>Desconectar</Button>}
            </div>
          </div>
          <div className="space-y-3 rounded-xl border border-line p-4">
            <div>
              <h3 className="text-sm font-medium">Conectar aplicativos de IA instalados</h3>
              <p className="mt-1 text-xs text-muted">Configura o aplicativo para usar os perfis do gateway local. A confirmação do sistema é exibida antes de qualquer alteração.</p>
            </div>
            {desktopTargets.map((target) => (
              <article key={target.id} className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-medium">{target.name}</h4>
                  <p className="mt-1 text-xs text-muted">{target.desc} · {target.connected ? `Perfil configurado · gateway ${target.gateway_running ? 'ativo' : 'parado'}` : target.installed === true ? 'Aplicativo instalado' : target.installed === false ? (target.id === 'claude_code' ? 'CLI não encontrada no PATH' : target.profile_found ? 'Perfil local encontrado; aplicativo não instalado' : 'Aplicativo não instalado') : 'Instalação não detectada neste sistema'}</p>
                  {target.id === 'claude_desktop' && target.connected && <p className="mt-1 text-xs text-muted">Feche e reabra o Claude Desktop para carregar a configuração.</p>}
                </div>
                {target.connected
                  ? <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void setDesktopTargetConnection(target, false)}>Desconectar e restaurar</Button>
                  : <Button variant="secondary" disabled={busy || runtime !== 'desktop' || !target.installed || !state.models.length} onClick={() => void setDesktopTargetConnection(target, true)}>Conectar</Button>}
              </article>
            ))}
            {!desktopTargets.length && <p className="text-xs text-muted">Nenhum destino disponível para consulta.</p>}
          </div>
        </>
      )}

      {catalog.length > 0 && <p className="text-xs text-subtle">Catálogo de provedores disponível: {catalog.length} perfis. Os modos são habilitados conforme o suporte verificado.</p>}

      {!showForm ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || runtime !== 'desktop'} onClick={() => setShowForm(true)}><Plus className="size-4" /> Adicionar endpoint API</Button>
          {catalog.filter((entry) => entry.kind === 'oauth' && ['codex', 'claude', 'gemini'].includes(entry.source ?? '') && !state?.providers.some((provider) => provider.auth?.source === entry.source)).map((entry) => (
            <Button key={entry.id} variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void addOAuthProfile(entry)}>Adicionar {entry.label} OAuth</Button>
          ))}
        </div>
      ) : (
        <form onSubmit={(event) => void addProvider(event)} className="space-y-3 rounded-xl border border-line p-4">
          <h3 className="font-medium">Novo endpoint compatível</h3>
          <label className="block space-y-1 text-sm">Nome<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>
          <label className="block space-y-1 text-sm">URL base<input required type="url" maxLength={2048} placeholder="https://api.example.com/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={inputClass} /></label>
          <label className="block space-y-1 text-sm">Chave de API<input required type="password" autoComplete="new-password" maxLength={16384} value={apiKey} onChange={(e) => setApiKey(e.target.value)} className={inputClass} /></label>
          <label className="block space-y-1 text-sm">Modelos <span className="text-xs text-muted">um por linha: id|nome</span><textarea required rows={4} maxLength={32768} value={models} onChange={(e) => setModels(e.target.value)} className={inputClass} /></label>
          <div className="flex gap-2"><Button type="submit" disabled={busy}>Salvar perfil local</Button><Button variant="secondary" type="button" disabled={busy} onClick={() => setShowForm(false)}>Cancelar</Button></div>
        </form>
      )}
    </section>
  )
}
