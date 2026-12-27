import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { bridge, runtime } from '../../lib/platform'
import { useStore } from '../../store'
import { Button, SettingRow, inputClass } from '../ui'
import type { ProviderBridgeMethod } from '../../../../shared/bridge'
import { applyBridgeRefresh, createBridgeRefreshGeneration, isVerifiedTargetSnapshot, refreshBridgeOnLoginReturn } from './bridge-refresh'
import { filterBridgeModels, selectVisibleBridgeModels } from './bridge-model-filter'
import { BridgeOAuthStatus } from './BridgeOAuthStatus'
import { resolveBridgeResultView, type BridgeResultView } from './bridge-result-view'
import { BridgeTaskResultForm } from './BridgeTaskResultForm'
import { BridgeMetricsBreakdown } from './BridgeMetricsBreakdown'
import { needsReplacementCredential } from './bridge-provider-edit'

type BridgeProvider = {
  name: string
  base_url: string
  auth_type: string
  protocol: string
  models: Array<{ id: string; label: string }>
  auth?: { connected?: boolean; configured?: boolean; status?: string; source?: string; expired?: boolean; credential_mode?: 'parallax' | 'cli-consented'; cli_refresh_writeback_supported?: boolean; cli_refresh_writeback?: boolean; cli_refresh_writeback_failed?: boolean }
}
type ProviderDetail = {
  ok: boolean
  name: string
  base_url: string
  models_raw: string
  protocol: string
  has_key: boolean
  has_cookie: boolean
  auth: { kind?: string; source?: string }
  error?: string
}
type BridgeState = { providers: BridgeProvider[]; active_model: string; models: Array<{ value: string; label: string }> }
type BridgeDesktopSettings = { settings: { close_to_tray: boolean; start_with_windows: boolean; start_minimized?: boolean }; port?: number | null; running?: boolean; autostart?: boolean; autostart_supported?: boolean }
type BridgeCatalogEntry = { id: string; label: string; kind: string; source?: string; description?: string; base_url?: string; protocol?: string; models?: string }
type DesktopTarget = { id: 'claude_code' | 'claude_desktop' | 'codex'; name: string; desc: string; protocol: string; installed: boolean | null; profile_found?: boolean; connected: boolean; gateway_running: boolean; mode?: string; restart_required?: boolean }
type ProxyCredential = { id: string; name: string; scopes: string[]; state: string }
type StoredResult = { id: string; job_id: string; agent: string; bytes: number; content?: string }
type ResultsStatus = { enabled: boolean; items: StoredResult[] }
type BridgeEvent = { ts: number; path?: string | null; method?: string | null; status?: number | null; ms?: number | null; provider?: string | null; model?: string | null; kind?: string | null; reason?: string | null; token_name?: string | null; scope?: string | null }
type BridgeMetrics = { requests: number; errors: number; avg_ms: number; uptime_s: number; running: boolean; port?: number | null; events: BridgeEvent[] }
type DiscoveredModel = { id: string; label: string; free: boolean }
type DshProvider = { name: string; display: string; base_url: string; env_key: string; env_available: boolean; already: boolean; model_count: number; models: Array<{ id: string; label: string }> }

export function searchBridgeCatalog(entries: BridgeCatalogEntry[], query: string): BridgeCatalogEntry[] {
  const normalized = query.trim().toLocaleLowerCase()
  return entries.filter((entry) =>
    !normalized || `${entry.label} ${entry.description ?? ''} ${entry.source ?? ''}`.toLocaleLowerCase().includes(normalized),
  )
}

export function hasVisibleBridgeCatalogSelection(entries: BridgeCatalogEntry[], query: string, source: string): boolean {
  return Boolean(source) && searchBridgeCatalog(entries, query).some((entry) => entry.source === source)
}

function useBridgeCall() {
  return async <T,>(method: ProviderBridgeMethod, ...args: unknown[]): Promise<T> => {
    if (!bridge?.providerBridge) throw new Error('O gateway local só está disponível no aplicativo desktop Parallax.')
    return await bridge.providerBridge.call(method, ...args) as T
  }
}

export function ProviderBridgePanel() {
  const call = useBridgeCall()
  const refreshGeneration = useRef(createBridgeRefreshGeneration()).current
  const parallaxProvider = useStore((s) => s.providers.find((provider) => provider.presetId === 'ai-bridge-gateway'))
  const addParallaxProvider = useStore((s) => s.addProvider)
  const updateProvider = useStore((s) => s.updateProvider)
  const removeParallaxProvider = useStore((s) => s.removeProvider)
  const refreshKeys = useStore((s) => s.refreshKeys)
  const [state, setState] = useState<BridgeState | null>(null)
  const [desktopSettings, setDesktopSettings] = useState<BridgeDesktopSettings | null>(null)
  const [catalog, setCatalog] = useState<BridgeCatalogEntry[]>([])
  const [catalogSearch, setCatalogSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [editingName, setEditingName] = useState<string | null>(null)
  const [originalUrl, setOriginalUrl] = useState('')
  const [editingAuth, setEditingAuth] = useState('api_key')
  const [oauthSource, setOauthSource] = useState('')
  const [protocol, setProtocol] = useState('chat')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState('')
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModel[]>([])
  const [modelSearch, setModelSearch] = useState('')
  const [selectedModels, setSelectedModels] = useState<string[]>([])
  const [onlyFreeModels, setOnlyFreeModels] = useState(false)
  const visibleModels = filterBridgeModels(discoveredModels, modelSearch, onlyFreeModels)
  const [discoveryMessage, setDiscoveryMessage] = useState('')
  const [connectionMessage, setConnectionMessage] = useState('')
  const clearProbeResults = () => {
    setDiscoveredModels([])
    setSelectedModels([])
    setDiscoveryMessage('')
    setConnectionMessage('')
  }
  const [gatewayUrl, setGatewayUrl] = useState('')
  const [oauthPending, setOauthPending] = useState<string[]>([])
  const [desktopTargets, setDesktopTargets] = useState<DesktopTarget[]>([])
  const [targetsVerified, setTargetsVerified] = useState(false)
  const [proxyCredentials, setProxyCredentials] = useState<ProxyCredential[]>([])
  const [clientName, setClientName] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [clientScopes, setClientScopes] = useState<string[]>(['inference', 'models:read'])
  const [resultsStatus, setResultsStatus] = useState<ResultsStatus | null>(null)
  const [selectedResult, setSelectedResult] = useState<BridgeResultView | null>(null)
  const [resultSaveNotice, setResultSaveNotice] = useState<string | null>(null)
  const [routingPolicy, setRoutingPolicy] = useState<{allow_fallback: boolean; max_attempts: number} | null>(null)
  const [diagnosticView, setDiagnosticView] = useState<'metrics' | 'logs' | null>(null)
  const [metrics, setMetrics] = useState<BridgeMetrics | null>(null)
  const [events, setEvents] = useState<BridgeEvent[]>([])
  const [logStatus, setLogStatus] = useState<{writable: boolean; error: string} | null>(null)
  const [dshProviders, setDshProviders] = useState<DshProvider[] | null>(null)
  const [selectedDshProviders, setSelectedDshProviders] = useState<string[]>([])
  const [dshMessage, setDshMessage] = useState('')
  const [dshDiscoverModels, setDshDiscoverModels] = useState(false)
  const canProbeProvider = editingAuth === 'api_key' ? Boolean(apiKey) : editingAuth === 'cookie' && Boolean(apiKey || editingName)
  const oauthCatalog = catalog.filter((entry) => entry.kind === 'oauth' && entry.source)
  const filteredOauthCatalog = searchBridgeCatalog(oauthCatalog, catalogSearch)

  const openCookieEditor = async () => {
    try {
      await bridge?.openExternal('https://chromewebstore.google.com/detail/cookie-editor/ookdjilphngeeeghgngjabigmpepanpl')
      setConnectionMessage('Exporte o cookie do serviço compatível e cole-o no campo. O Parallax guarda o valor no keyring do sistema.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível abrir a página do Cookie Editor.')
    }
  }

  const refresh = async () => {
    const generation = refreshGeneration.start()
    setTargetsVerified(false)
    setBusy(true)
    setError('')
    try {
      const results = await Promise.allSettled([
        call<{ ok: boolean } & BridgeState>('state'),
        call<{ catalog: BridgeCatalogEntry[] }>('catalog'),
        runtime === 'desktop' ? bridge?.providerBridge?.desktopTargets() : Promise.resolve([]),
        call<BridgeDesktopSettings>('get_settings'),
      ] as const)
      if (!refreshGeneration.isCurrent(generation)) return
      const [stateResult,catalogResult,targetsResult,settingsResult]=results
      applyBridgeRefresh(stateResult,setState)
      applyBridgeRefresh(catalogResult,value=>setCatalog(value.catalog))
      applyBridgeRefresh(targetsResult,value=>setDesktopTargets((value??[]) as DesktopTarget[]))
      setTargetsVerified(runtime === 'desktop' && isVerifiedTargetSnapshot(targetsResult))
      applyBridgeRefresh(settingsResult,setDesktopSettings)
      const failures=results.filter(result=>result.status==='rejected')
      if(failures.length) setError(`Não foi possível atualizar ${failures.length} seção(ões) do gateway. Os dados disponíveis foram preservados.`)
      if (runtime === 'desktop') {
        const details=await Promise.allSettled([call<{tokens:ProxyCredential[]}>('proxy_auth_status'),
          call<ResultsStatus>('results_status'),call<{policy:{allow_fallback:boolean;max_attempts:number}}>('routing_status')])
        if (!refreshGeneration.isCurrent(generation)) return
        applyBridgeRefresh(details[0],value=>setProxyCredentials(value.tokens))
        applyBridgeRefresh(details[1],setResultsStatus)
        applyBridgeRefresh(details[2],value=>setRoutingPolicy(value.policy))
        if(details.some(result=>result.status==='rejected')) setError('Atualização parcial do gateway. Algumas configurações não puderam ser consultadas.')
      }
      if(stateResult.status==='fulfilled') setOauthPending((current) => current.filter((name) => !stateResult.value.providers.some((provider) => provider.name === name && provider.auth?.connected)))
    } catch (cause) {
      if (!refreshGeneration.isCurrent(generation)) return
      setError(cause instanceof Error ? cause.message : 'Não foi possível iniciar o gateway local.')
    } finally {
      if (refreshGeneration.isCurrent(generation)) setBusy(false)
    }
  }

  const showDiagnostics = async (view: 'metrics' | 'logs') => {
    setBusy(true)
    setError('')
    try {
      if (view === 'metrics') {
        const result = await call<BridgeMetrics & { ok: boolean }>('get_metrics')
        setMetrics(result)
      } else {
        const result = await call<{ ok: boolean; events: BridgeEvent[]; log_status?: {writable: boolean; error: string} }>('get_logs', 100)
        setEvents(result.events)
        setLogStatus(result.log_status ?? null)
      }
      setDiagnosticView(view)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os dados de operação.')
    } finally {
      setBusy(false)
    }
  }

  const discoverDshProfiles = async () => {
    setBusy(true)
    setError('')
    setDshMessage('')
    try {
      const result = await call<{ ok: boolean; providers: DshProvider[] }>('dsh_providers')
      setDshProviders(result.providers)
      setSelectedDshProviders(result.providers.filter((provider) => !provider.already && provider.model_count > 0).map((provider) => provider.name))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível localizar perfis do DeepSeek Harness.')
    } finally { setBusy(false) }
  }

  const importDshProfiles = async () => {
    if (!selectedDshProviders.length || !window.confirm(`Importar ${selectedDshProviders.length} perfil(is) do DeepSeek Harness para o gateway local?${dshDiscoverModels ? ' A descoberta consultará os endpoints dos provedores selecionados.' : ''}`)) return
    setBusy(true)
    setError('')
    setDshMessage('')
    try {
      const result = await call<{ ok: boolean; imported?: string[]; skipped?: Array<{ name: string; reason: string }> }>('import_dsh_providers', selectedDshProviders, dshDiscoverModels)
      await refresh()
      setDshMessage(`${result.imported?.length ?? 0} perfil(is) importado(s). ${dshDiscoverModels ? 'A descoberta foi solicitada aos provedores.' : 'Nenhuma chamada de rede foi feita.'}`)
      setDshProviders((current) => current?.map((provider) => ({ ...provider, already: provider.already || (result.imported ?? []).includes(provider.name) })) ?? null)
      setSelectedDshProviders([])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível importar os perfis selecionados.')
    } finally { setBusy(false) }
  }

  const setDesktopSetting = async (key: 'close_to_tray' | 'start_with_windows', value: boolean) => {
    setBusy(true)
    setError('')
    try {
      const result = await call<{ ok: boolean; settings?: BridgeDesktopSettings['settings'] }>('set_setting', key, value)
      if (!result.ok || !result.settings) throw new Error('O Parallax não confirmou a alteração da preferência.')
      setDesktopSettings((current) => current ? {
        ...current,
        settings: result.settings!,
        ...(key === 'start_with_windows' ? { autostart: value } : {}),
      } : current)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a preferência do Parallax.')
      await refresh()
    } finally { setBusy(false) }
  }

  const toggleLocalProxy = async () => {
    if (!desktopSettings || runtime !== 'desktop' || !bridge?.providerBridge) return
    if (desktopSettings.running && !window.confirm('Parar o proxy local? Os clientes conectados a este gateway perderão a conexão.')) return
    setBusy(true)
    setError('')
    try {
      if (desktopSettings.running) {
        await bridge.providerBridge.stopProxy()
      } else {
        await bridge.providerBridge.startProxy()
      }
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível alterar o estado do proxy local.')
      await refresh()
    } finally { setBusy(false) }
  }

  useEffect(() => {
    void refresh()
    return () => { refreshGeneration.invalidate() }
  }, [])

  useEffect(() => {
    // Browser OAuth completes outside the renderer. Refresh on return so the
    // agent registry and the connection indicator observe the new session.
    return refreshBridgeOnLoginReturn(window, oauthPending.length > 0, () => { void refresh() })
  }, [oauthPending.length])

  const addProvider = async (event: FormEvent) => {
    event.preventDefault()
    if (editingName && needsReplacementCredential(editingAuth, originalUrl, baseUrl, apiKey)) {
      setError('A origem do endpoint mudou. Informe uma nova credencial para esta origem antes de salvar.')
      return
    }
    if (!editingName && editingAuth === 'oauth' && !hasVisibleBridgeCatalogSelection(oauthCatalog, catalogSearch, oauthSource)) {
      setError('Selecione uma fonte OAuth visível no catálogo antes de salvar.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = editingName
        ? await call<{ ok: boolean; error?: string }>('update_provider', editingName, {
            name, base_url: baseUrl, api_key: editingAuth === 'api_key' ? apiKey : '',
            cookie: editingAuth === 'cookie' ? apiKey : '', models_raw: models, protocol,
          })
        : await call<{ ok: boolean; error?: string }>('add_provider', {
            name, base_url: baseUrl, api_key: editingAuth === 'api_key' ? apiKey : '',
            cookie: editingAuth === 'cookie' ? apiKey : '', models_raw: models,
            auth: editingAuth === 'oauth' ? { kind: 'oauth', source: oauthSource } : { kind: editingAuth }, protocol, env_key: '',
          })
      if (!result.ok) throw new Error(result.error || 'O gateway recusou a configuração.')
      setName(''); setBaseUrl(''); setApiKey(''); setModels(''); setEditingName(null); setProtocol('chat'); setShowForm(false)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar o provedor.')
    } finally {
      setBusy(false)
    }
  }

  const editProvider = async (provider: BridgeProvider) => {
    setBusy(true)
    setError('')
    try {
      const detail = await call<ProviderDetail>('provider_detail', provider.name)
      if (!detail.ok) throw new Error(detail.error || 'Não foi possível abrir os detalhes do perfil.')
      setEditingName(detail.name)
      setOriginalUrl(detail.base_url)
      setEditingAuth(detail.auth?.kind || 'api_key')
      setName(detail.name)
      setBaseUrl(detail.base_url)
      setApiKey('')
      setModels(detail.models_raw)
      setProtocol(detail.protocol || 'chat')
      setDiscoveredModels([])
      setDiscoveryMessage('')
      setConnectionMessage('')
      setShowForm(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível abrir o perfil para edição.')
    } finally {
      setBusy(false)
    }
  }

  const cancelProviderForm = () => {
    setShowForm(false)
    setEditingName(null)
    setOriginalUrl('')
    setName('')
    setBaseUrl('')
    setApiKey('')
    setModels('')
    setProtocol('chat')
    setEditingAuth('api_key')
    setOauthSource('')
    setDiscoveredModels([])
    setDiscoveryMessage('')
    setConnectionMessage('')
  }

  const fetchModels = async () => {
    setBusy(true)
    setError('')
    setDiscoveryMessage('')
    try {
      const result = await call<{ ok: boolean; models?: DiscoveredModel[]; total?: number; free_count?: number; error?: string }>(
        'fetch_models', baseUrl, apiKey, editingAuth, editingName ?? '',
      )
      if (!result.ok) throw new Error(result.error || 'O endpoint não retornou uma lista de modelos.')
      const found = Array.isArray(result.models) ? result.models : []
      setDiscoveredModels(found)
      setModelSearch('')
      setSelectedModels(found.map((model) => model.id))
      setDiscoveryMessage(`${result.total ?? found.length} modelos encontrados · ${result.free_count ?? 0} gratuitos`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível buscar os modelos.')
    } finally {
      setBusy(false)
    }
  }

  const testProviderConnection = async () => {
    setBusy(true)
    setError('')
    setConnectionMessage('')
    try {
      const result = await call<{ ok: boolean; models_count?: number; message?: string; error?: string }>(
        'test_provider', baseUrl, apiKey, editingAuth, editingName ?? '',
      )
      if (!result.ok) throw new Error(result.error || 'Não foi possível validar o endpoint.')
      setConnectionMessage(`${result.message || 'Conexão confirmada.'} ${result.models_count ?? 0} modelos disponíveis.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível testar o endpoint.')
    } finally {
      setBusy(false)
    }
  }

  const applySelectedModels = () => {
    const existing = new Set(models.split(/\r?\n/).map((line) => line.split('|', 1)[0].trim()).filter(Boolean))
    const selectedLines = discoveredModels
      .filter((model) => selectedModels.includes(model.id) && !existing.has(model.id))
      .map((model) => model.label && model.label !== model.id ? `${model.id}|${model.label}` : model.id)
    if (selectedLines.length) setModels([models.trimEnd(), ...selectedLines].filter(Boolean).join('\n'))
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

  const setActiveModel = async (modelId: string) => {
    if (!modelId || modelId === state?.active_model) return
    setBusy(true)
    setError('')
    try {
      const result = await call<{ ok: boolean; active_model?: string; error?: string }>('set_active_model', modelId)
      if (!result.ok) throw new Error(result.error || 'Não foi possível atualizar o modelo padrão.')
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível atualizar o modelo padrão.')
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

  const refreshOAuth = async (provider: BridgeProvider) => {
    setBusy(true); setError(''); setConnectionMessage('')
    try {
      const result = await call<{ ok: boolean; renewed?: boolean; needs_login?: boolean; error?: string }>('oauth_refresh', provider.name)
      if (!result.ok) throw new Error(result.error || 'Não foi possível renovar a sessão OAuth.')
      if (result.needs_login) {
        const login = await bridge?.providerBridge?.beginOAuth(provider.name)
        if (!login?.ok) throw new Error('A sessão expirou e o login OAuth não foi iniciado.')
        setOauthPending((current) => current.includes(provider.name) ? current : [...current, provider.name])
        setConnectionMessage(`A sessão ${provider.name} precisa de novo login. Conclua a autorização no navegador.`)
      } else if (result.renewed) {
        setConnectionMessage(`Sessão OAuth de ${provider.name} renovada.`)
      } else {
        throw new Error('O serviço não confirmou a renovação OAuth.')
      }
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível renovar a sessão OAuth.')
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

  const setOAuthCredentialMode = async (provider: BridgeProvider, mode: 'parallax' | 'cli-consented') => {
    setBusy(true); setError(''); setConnectionMessage('')
    try {
      const result = await call<{ ok: boolean; cancelled?: boolean; error?: string }>('oauth_set_credential_mode', provider.name, mode)
      if (!result.ok) throw new Error(result.error || 'Não foi possível alterar a origem da sessão OAuth.')
      if (result.cancelled) {
        setConnectionMessage('A autorização de leitura da sessão CLI foi cancelada. O Parallax não usará essa sessão.')
        return
      }
      setConnectionMessage(mode === 'cli-consented'
        ? `Parallax está autorizado a ler a sessão CLI de ${provider.name}. Tokens renovados ficam no keyring do Parallax.`
        : `A leitura da sessão CLI de ${provider.name} foi revogada. Conecte uma sessão OAuth própria do Parallax.`)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível alterar a origem da sessão OAuth.')
    } finally { setBusy(false) }
  }

  const setOAuthCliRefreshWriteback = async (provider: BridgeProvider, enabled: boolean) => {
    if (enabled && !window.confirm(
      `Permitir que o Parallax escreva tokens OAuth renovados no arquivo de credenciais da CLI ${provider.name}? Isso pode alterar a sessão usada por essa CLI. A autorização vale somente para este perfil e pode ser revogada aqui.`
    )) return
    setBusy(true); setError(''); setConnectionMessage('')
    try {
      const result = await call<{ ok: boolean; error?: string }>(
        'oauth_set_cli_refresh_writeback', provider.name, enabled,
      )
      if (!result.ok) throw new Error(result.error || 'Não foi possível alterar a sincronização da sessão CLI.')
      setConnectionMessage(enabled
        ? `A renovação OAuth de ${provider.name} poderá atualizar o arquivo de sessão CLI, mediante esta autorização explícita.`
        : `A sincronização da sessão CLI de ${provider.name} foi desativada.`)
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível alterar a sincronização da sessão CLI.')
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
    if (!targetsVerified) return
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

  const activateDesktopTarget = async (target: DesktopTarget, mode: 'bridge' | 'original') => {
    if (!targetsVerified) return
    setBusy(true)
    setError('')
    try {
      const result = await bridge?.providerBridge?.activateDesktopTarget(target.id, mode)
      if (result && !result.ok && !result.canceled) throw new Error(result.error || 'A ativação do modo do aplicativo falhou.')
      if (result?.ok) {
        if (result.message) setConnectionMessage(result.message)
        await refresh()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível ativar o modo do aplicativo.')
    } finally { setBusy(false) }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Gateway de compatibilidade</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">Conecte provedores por API ou OAuth e use seus modelos nas conversas do Parallax.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => void refresh()}><RefreshCw className="size-4" /> Atualizar</Button>
          <Button variant="secondary" disabled={busy} onClick={() => void showDiagnostics('metrics')}>Métricas</Button>
          <Button variant="secondary" disabled={busy} onClick={() => void showDiagnostics('logs')}>Logs</Button>
        </div>
      </header>

      {runtime !== 'desktop' && <p className="rounded-lg border border-line bg-sidebar p-3 text-sm text-muted">O serviço local requer o aplicativo desktop Parallax.</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {dshMessage && <p role="status" className="rounded-lg border border-line p-3 text-sm text-ok">{dshMessage}</p>}
      {busy && !state && <p role="status" className="text-sm text-muted">Conectando ao serviço local…</p>}

      {state && (
        <>
          {diagnosticView === 'metrics' && metrics && (
            <section aria-label="Métricas do gateway" className="rounded-xl border border-line p-4">
              <h3 className="text-sm font-medium">Monitoramento do gateway</h3>
              <p className="mt-2 text-xs text-muted">
                {metrics.requests} requisições · {metrics.errors} erros · média {metrics.avg_ms} ms · ativo {Math.floor(metrics.uptime_s / 60)} min · proxy {metrics.running ? `ativo na porta ${metrics.port ?? '—'}` : 'parado'}
              </p>
              <BridgeMetricsBreakdown metrics={metrics} />
            </section>
          )}
          {diagnosticView === 'logs' && (
            <section aria-label="Eventos recentes do gateway" className="rounded-xl border border-line p-4">
              <h3 className="text-sm font-medium">Eventos recentes</h3>
              {logStatus && !logStatus.writable && <p role="alert" className="mt-2 text-xs text-danger">Log indisponível para gravação · {logStatus.error}</p>}
              {events.length ? (
                <ul className="mt-2 max-h-64 divide-y divide-line overflow-auto text-xs">
                  {events.map((event, index) => (
                    <li key={`${event.ts}-${index}`} className="flex flex-wrap gap-x-3 gap-y-1 py-2 text-muted">
                      <time>{new Date(event.ts * 1000).toLocaleString()}</time>
                      <span>{event.kind ? `${event.kind} · ` : ''}{event.provider ? `${event.provider} · ` : ''}{event.method} {event.path}</span>
                      <span className={(event.status ?? 0) >= 400 ? 'text-danger' : ''}>{event.status ?? '—'} · {event.ms ?? '—'} ms</span>
                      {event.reason && <span>{event.reason}</span>}
                      {event.token_name && <span>{event.token_name}</span>}
                      {event.scope && <span>{event.scope}</span>}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-xs text-muted">Nenhum evento registrado.</p>}
            </section>
          )}
          {desktopSettings && (
            <section aria-label="Preferências do Parallax" className="space-y-3 rounded-xl border border-line p-4">
              <div>
                <h3 className="text-sm font-medium">Preferências do Parallax</h3>
                <p className="mt-1 text-xs text-muted">A bandeja do sistema oferece os comandos para reabrir o aplicativo ou sair.</p>
              </div>
              <label className="flex items-start gap-3 border-t border-line pt-3 text-sm">
                <input type="checkbox" className="mt-1" checked={desktopSettings.settings.close_to_tray} disabled={busy || runtime !== 'desktop'} onChange={(event) => void setDesktopSetting('close_to_tray', event.target.checked)} />
                <span><span className="font-medium">Ao fechar, manter na bandeja</span><span className="mt-1 block text-xs text-muted">O X oculta a janela. Reabra pelo ícone Parallax na bandeja ou escolha Sair para encerrar o processo.</span></span>
              </label>
              <label className="flex items-start gap-3 border-t border-line pt-3 text-sm">
                <input type="checkbox" className="mt-1" checked={desktopSettings.autostart ?? desktopSettings.settings.start_with_windows} disabled={busy || runtime !== 'desktop' || !desktopSettings.autostart_supported} onChange={(event) => void setDesktopSetting('start_with_windows', event.target.checked)} />
                <span><span className="font-medium">Iniciar Parallax com o Windows</span><span className="mt-1 block text-xs text-muted">Adiciona ou remove o Parallax da inicialização do usuário atual. Quando inicia pelo Windows, o aplicativo abre oculto; use o ícone da bandeja para mostrá-lo.</span></span>
              </label>
              {desktopSettings.autostart_supported === false && <p className="text-xs text-muted">A inicialização automática só é suportada no Windows nesta integração.</p>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <div>
                  <p role="status" className="text-xs text-muted">Proxy local: {desktopSettings.running ? `ativo · http://127.0.0.1:${desktopSettings.port ?? '—'}/v1` : 'parado'}</p>
                  <p className="mt-1 text-xs text-muted">O servidor aceita conexões somente do próprio computador e exige autenticação local.</p>
                </div>
                <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void toggleLocalProxy()}>
                  {desktopSettings.running ? 'Parar proxy local' : 'Iniciar proxy local'}
                </Button>
              </div>
            </section>
          )}
          <SettingRow title="Modelo padrão do gateway" description="Novas sessões que usam o gateway local selecionarão este modelo.">
            <select
              aria-label="Modelo padrão do gateway"
              className={inputClass}
              value={state.active_model}
              disabled={busy || state.models.length === 0}
              onChange={(event) => void setActiveModel(event.target.value)}
            >
              {!state.active_model && <option value="">Selecione um modelo</option>}
              {state.models.map((model) => <option key={model.value} value={model.value}>{model.label}</option>)}
            </select>
            <span className="text-xs text-muted">{state.providers.length} perfis · {state.models.length} modelos</span>
          </SettingRow>
          <div className="divide-y divide-line rounded-xl border border-line">
            {state.providers.length === 0 && <p className="p-4 text-sm text-muted">Nenhum perfil de inferência configurado.</p>}
            {state.providers.map((provider) => (
              <article key={provider.name} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-medium">{provider.name}</h3>
                  <p className="mt-1 truncate text-xs text-subtle">{provider.base_url} · {provider.protocol} · {provider.models.length} modelos</p>
                </div>
                <span className="rounded-md bg-hover px-2 py-1 text-xs text-muted">{provider.auth_type === 'oauth' ? (provider.auth?.connected ? (provider.auth.expired ? 'OAuth expirado' : 'OAuth conectado') : 'OAuth desconectado') : 'API'}</span>
                {provider.auth_type === 'oauth' && <BridgeOAuthStatus key={`${provider.name}:${provider.auth?.connected}:${provider.auth?.expired}:${provider.auth?.credential_mode}`} name={provider.name} call={call} disabled={busy || runtime !== 'desktop'} />}
                <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void editProvider(provider)}><Pencil className="size-4" /> Editar</Button>
                <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={async () => {
                  setBusy(true)
                  setError('')
                  try {
                    const result = await call<{ok: boolean; cancelled?: boolean; error?: string}>('refresh_provider_catalog', provider.name)
                    if (result.cancelled) return
                    if (!result.ok) throw new Error(result.error || 'Falha ao atualizar catálogo.')
                    await refresh()
                  } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao atualizar catálogo.') }
                  finally { setBusy(false) }
                }}>Atualizar modelos</Button>
                {provider.auth_type === 'oauth' && provider.auth?.connected !== true && !oauthPending.includes(provider.name) && <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void beginOAuth(provider)}>Entrar no Parallax</Button>}
                {provider.auth_type === 'oauth' && provider.auth?.connected === true && !oauthPending.includes(provider.name) && <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void refreshOAuth(provider)}>{provider.auth.expired ? 'Reautenticar' : 'Renovar sessão'}</Button>}
                {provider.auth_type === 'oauth' && provider.auth?.credential_mode !== 'cli-consented' && <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void setOAuthCredentialMode(provider, 'cli-consented')}>Autorizar leitura da sessão CLI</Button>}
                {provider.auth_type === 'oauth' && provider.auth?.credential_mode === 'cli-consented' && <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void setOAuthCredentialMode(provider, 'parallax')}>Revogar acesso à sessão CLI</Button>}
                {provider.auth_type === 'oauth' && provider.auth?.credential_mode === 'cli-consented' && provider.auth.cli_refresh_writeback_supported && <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void setOAuthCliRefreshWriteback(provider, provider.auth?.cli_refresh_writeback !== true)}>{provider.auth.cli_refresh_writeback ? 'Parar de sincronizar renovação com CLI' : 'Autorizar gravação de tokens renovados na CLI'}</Button>}
                {provider.auth_type === 'oauth' && oauthPending.includes(provider.name) && <><Button variant="secondary" disabled={busy} onClick={() => void refresh()}>Verificar login</Button><Button variant="secondary" disabled={busy} onClick={() => void cancelOAuth(provider)}>Cancelar login</Button></>}
                <button type="button" aria-label={`Remover ${provider.name}`} className="rounded p-2 text-muted hover:bg-hover hover:text-danger" disabled={busy} onClick={() => void removeProvider(provider)}><Trash2 className="size-4" /></button>
                {provider.auth_type === 'oauth' && provider.auth?.cli_refresh_writeback_failed && <span role="status" className="basis-full text-xs text-danger">A renovação foi guardada no keyring do Parallax, mas não foi sincronizada com o arquivo CLI. Verifique a permissão do arquivo ou revogue a sincronização.</span>}
              </article>
            ))}
          </div>
          <div className="rounded-lg border border-line bg-sidebar p-3 text-xs leading-relaxed text-muted">
            Por padrão, o Parallax guarda tokens no próprio keyring e não altera arquivos de CLI. Autorizar a leitura da sessão CLI é uma permissão separada. Para Codex, Claude, Gemini e Wrangler há uma segunda autorização opcional para escrever tokens renovados no arquivo da CLI; ela começa desativada e pode ser revogada por perfil. Revogar impede gravações futuras depois que a renovação em andamento terminar; tokens já gravados no arquivo CLI não são apagados nem restaurados automaticamente.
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
            <h3 className="text-sm font-medium">Encaminhamento entre provedores</h3>
            <p className="text-xs text-muted">O fallback pode enviar o contexto a outro provedor configurado após falha transitória. Somente modelos compatíveis são considerados.</p>
            <label className="flex gap-2 text-xs">
              <input type="checkbox" checked={routingPolicy?.allow_fallback === true} disabled={busy || !routingPolicy} onChange={async event => {
                const enabled = event.target.checked
                setBusy(true)
                try {
                  const result = await call<{ok: boolean; policy?: {allow_fallback: boolean; max_attempts: number}}>('routing_set', enabled, enabled ? 2 : 1)
                  if (result.ok && result.policy) setRoutingPolicy(result.policy)
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao alterar encaminhamento.') }
                finally { setBusy(false) }
              }} /> Permitir provedor alternativo
            </label>
            {routingPolicy?.allow_fallback && <label className="flex items-center gap-2 text-xs">Máximo de tentativas
              <select value={routingPolicy.max_attempts} disabled={busy} onChange={async event => {
                const attempts = Number(event.target.value)
                setBusy(true)
                try {
                  const result = await call<{ok: boolean; policy?: {allow_fallback: boolean; max_attempts: number}}>('routing_set', true, attempts)
                  if (result.ok && result.policy) setRoutingPolicy(result.policy)
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao alterar limite.') }
                finally { setBusy(false) }
              }}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select>
            </label>}
          </div>
          <div className="space-y-3 rounded-xl border border-line p-4">
            <h3 className="text-sm font-medium">Resultados locais de agentes</h3>
            <p className="text-xs text-muted">O armazenamento é opcional. Ativar permite gravação mediante consentimento por tarefa.</p>
            <Button variant="secondary" disabled={busy || !resultsStatus} onClick={async () => {
              setBusy(true)
              setError('')
              try {
                await call('results_set_enabled', !resultsStatus?.enabled)
                setSelectedResult(null)
                setResultsStatus(await call<ResultsStatus>('results_status'))
              } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao alterar armazenamento.') }
              finally { setBusy(false) }
            }}>{resultsStatus?.enabled ? 'Desativar armazenamento' : 'Ativar armazenamento'}</Button>
            {resultsStatus?.enabled && <BridgeTaskResultForm enabled={resultsStatus.enabled} call={call} onSaved={() => {
              void call<ResultsStatus>('results_status').then(setResultsStatus).catch(() => setError('Resultado guardado, mas a lista não pôde ser atualizada.'))
            }} />}
            {resultsStatus?.enabled && resultsStatus.items.map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <span className="flex-1 text-xs">{item.agent} · {item.job_id} · {item.bytes} bytes</span>
              {(['results_read', 'results_export', 'results_delete'] as const).map(action => <Button key={action} variant="secondary" disabled={busy} onClick={async () => {
                setBusy(true)
                setError('')
                setSelectedResult(null)
                setResultSaveNotice(null)
                try {
                  const response = await call<{ ok: boolean; result?: StoredResult; cancelled?: boolean; error?: string }>(action, item.id)
                  if (response.cancelled) return
                  if (!response.ok) throw new Error(response.error || 'Operação não concluída.')
                  if (action === 'results_delete') {
                    setSelectedResult(null)
                    setResultsStatus(await call<ResultsStatus>('results_status'))
                  } else setSelectedResult(resolveBridgeResultView(response,item.id,action === 'results_export' ? 'export' : 'read'))
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha no resultado.') }
                finally { setBusy(false) }
              }}>{action === 'results_read' ? 'Consultar' : action === 'results_export' ? 'Preparar exportação' : 'Excluir'}</Button>)}
            </div>)}
            {selectedResult && <div className="space-y-2">
              <p role="status" className="text-xs text-muted">{selectedResult.kind === 'export' ? 'Exportação redigida preparada para salvar.' : 'Visualização local do resultado.'}</p>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">{selectedResult.content}</pre>
              {selectedResult.kind === 'export' && <Button variant="secondary" onClick={async () => {
                try {
                  if (!bridge?.file) throw new Error('O salvamento está disponível no aplicativo desktop.')
                  const saved=await bridge.file.saveMarkdown(`resultado-${selectedResult.id}`, selectedResult.content)
                  setResultSaveNotice(saved.status === 'saved' ? 'Exportação salva.' : 'Salvamento cancelado.')
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao salvar resultado.') }
              }}>Salvar exportação em arquivo</Button>}
              <Button variant="secondary" onClick={() => {setSelectedResult(null);setResultSaveNotice(null)}}>Fechar resultado</Button>
              {resultSaveNotice && <p role="status" className="text-xs text-muted">{resultSaveNotice}</p>}
            </div>}
          </div>
          <div className="space-y-3 rounded-xl border border-line p-4">
            <h3 className="text-sm font-medium">Credenciais de clientes do gateway</h3>
            <p className="text-xs text-muted">Crie acesso limitado para um cliente externo. O segredo aparece uma única vez.</p>
            <form className="space-y-2" onSubmit={async (event) => {
              event.preventDefault()
              setBusy(true)
              setError('')
              setClientSecret('')
              try {
                const result = await call<{ ok: boolean; secret?: string }>('proxy_auth_create', clientName, clientScopes)
                if (result.ok && result.secret) {
                  setClientSecret(result.secret)
                  setClientName('')
                  const status = await call<{ tokens: ProxyCredential[] }>('proxy_auth_status')
                  setProxyCredentials(status.tokens)
                }
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : 'Não foi possível criar a credencial.')
              } finally { setBusy(false) }
            }}>
              <input className={inputClass} aria-label="Nome do cliente" placeholder="Nome do cliente" pattern="[a-zA-Z0-9_-]{1,40}" required value={clientName} onChange={event => setClientName(event.target.value)} />
              <div className="flex flex-wrap gap-3">
                {['inference', 'models:read', 'results:read'].map(scope => <label key={scope} className="flex gap-1 text-xs text-muted">
                  <input type="checkbox" checked={clientScopes.includes(scope)} onChange={event => setClientScopes(current => event.target.checked ? [...current, scope] : current.filter(item => item !== scope))} />{scope}
                </label>)}
              </div>
              <Button type="submit" disabled={busy || !clientName || !clientScopes.length}>Criar credencial</Button>
            </form>
            {clientSecret && <div role="status" className="space-y-2">
              <input aria-label="Segredo criado uma única vez" className={inputClass} readOnly value={clientSecret} />
              <Button variant="secondary" onClick={() => setClientSecret('')}>Ocultar segredo</Button>
            </div>}
            {proxyCredentials.map(item => <div key={item.id} className="flex items-center gap-2 border-t border-line pt-2">
              <span className="flex-1 text-xs">{item.name} · {item.scopes.join(', ')} · {item.state}</span>
              {item.state === 'active' && <Button variant="secondary" disabled={busy} onClick={async () => {
                setBusy(true)
                setError('')
                try {
                  await call('proxy_auth_revoke', item.id)
                  const status = await call<{ tokens: ProxyCredential[] }>('proxy_auth_status')
                  setProxyCredentials(status.tokens)
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Falha ao revogar credencial.') }
                finally { setBusy(false) }
              }}>Revogar</Button>}
            </div>)}
          </div>
          <div className="space-y-3 rounded-xl border border-line p-4">
            <div>
              <h3 className="text-sm font-medium">Conectar aplicativos de IA instalados</h3>
              <p className="mt-1 text-xs text-muted">Configura o aplicativo para usar os perfis do gateway local. A confirmação do sistema é exibida antes de qualquer alteração.</p>
              {connectionMessage && <p role="status" className="mt-2 text-xs text-ok">{connectionMessage}</p>}
            </div>
            {desktopTargets.map((target) => (
              <article key={target.id} className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-medium">{target.name}</h4>
                  <p className="mt-1 text-xs text-muted">{target.desc} · {target.connected ? `Perfil configurado · gateway ${target.gateway_running ? 'ativo' : 'parado'}` : target.installed === true ? 'Aplicativo instalado' : target.installed === false ? (target.id === 'claude_code' ? 'CLI não encontrada no PATH' : target.profile_found ? 'Perfil local encontrado; aplicativo não instalado' : 'Aplicativo não instalado') : 'Instalação não detectada neste sistema'}</p>
                  {target.mode && <p className="mt-1 text-xs text-muted">Modo informado pelo serviço · {target.mode === 'bridge' ? 'Gateway' : target.mode === 'original' ? 'Original' : target.mode}</p>}
                  {target.restart_required && <p className="mt-1 text-xs text-muted">Reinicie o aplicativo para carregar a configuração atual.</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={busy || !targetsVerified || runtime !== 'desktop' || target.installed !== true || !state.models.length} onClick={() => void activateDesktopTarget(target, 'bridge')}>Ativar gateway e abrir</Button>
                  <Button variant="secondary" disabled={busy || !targetsVerified || runtime !== 'desktop' || target.installed !== true} onClick={() => void activateDesktopTarget(target, 'original')}>Modo original e abrir</Button>
                  {target.connected
                    ? <Button variant="secondary" disabled={busy || !targetsVerified || runtime !== 'desktop'} onClick={() => void setDesktopTargetConnection(target, false)}>Desconectar e restaurar</Button>
                    : <Button variant="secondary" disabled={busy || !targetsVerified || runtime !== 'desktop' || !target.installed || !state.models.length} onClick={() => void setDesktopTargetConnection(target, true)}>Conectar</Button>}
                </div>
              </article>
            ))}
            {!targetsVerified && <p role="status" className="text-xs text-muted">Estado dos destinos não verificado. Atualize o gateway para habilitar as ações.</p>}
            {!desktopTargets.length && <p className="text-xs text-muted">Nenhum destino disponível para consulta.</p>}
          </div>
        </>
      )}

      {catalog.length > 0 && <p className="text-xs text-subtle">Catálogo de provedores disponível: {catalog.length} perfis. Os modos são habilitados conforme o suporte verificado.</p>}

      {!showForm ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || runtime !== 'desktop'} onClick={() => { cancelProviderForm(); setShowForm(true) }}><Plus className="size-4" /> Adicionar perfil de provedor</Button>
          <Button variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void discoverDshProfiles()}>Localizar perfis do DeepSeek Harness</Button>
          {catalog.filter((entry) => entry.kind === 'oauth' && ['codex', 'claude', 'gemini'].includes(entry.source ?? '') && !state?.providers.some((provider) => provider.auth?.source === entry.source)).map((entry) => (
            <Button key={entry.id} variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void addOAuthProfile(entry)}>Adicionar {entry.label} OAuth</Button>
          ))}
        </div>
      ) : (
        <form onSubmit={(event) => void addProvider(event)} className="space-y-3 rounded-xl border border-line p-4">
          <fieldset disabled={busy} className="space-y-3">
          <h3 className="font-medium">{editingName ? `Editar perfil: ${editingName}` : 'Novo endpoint compatível'}</h3>
          {editingName && <p className="text-xs text-muted">O método de autenticação é preservado. A credencial nunca é mostrada. Deixe o campo secreto vazio para mantê-la na mesma origem.</p>}
          {editingName && needsReplacementCredential(editingAuth, originalUrl, baseUrl, apiKey) && <p role="status" className="text-xs text-muted">Informe uma nova credencial para salvar o endpoint nesta origem.</p>}
          {!editingName && <label className="block space-y-1 text-sm">Autenticação<select value={editingAuth} onChange={(event) => { const nextAuth = event.target.value; const firstOAuth = catalog.find((entry) => entry.kind === 'oauth' && entry.source); setEditingAuth(nextAuth); setApiKey(''); if (nextAuth === 'oauth' && firstOAuth) { setOauthSource(firstOAuth.source ?? ''); setName(firstOAuth.label); setBaseUrl(firstOAuth.base_url ?? ''); setProtocol(firstOAuth.protocol ?? 'chat'); setModels(firstOAuth.models ?? '') } setDiscoveredModels([]); setDiscoveryMessage(''); setConnectionMessage('') }} className={inputClass}><option value="api_key">Chave de API</option><option value="cookie">Cookie de sessão</option><option value="oauth">Sessão OAuth da CLI</option></select></label>}
          {!editingName && editingAuth === 'oauth' && <>
            <label className="block space-y-1 text-sm">Buscar fonte no catálogo<input type="search" value={catalogSearch} onChange={(event) => { const query = event.target.value; setCatalogSearch(query); if (!hasVisibleBridgeCatalogSelection(oauthCatalog, query, oauthSource)) setOauthSource('') }} placeholder="Nome, descrição ou fonte" autoComplete="off" className={inputClass} /></label>
            <label className="block space-y-1 text-sm">Fonte OAuth<select required value={oauthSource} onChange={(event) => { const entry = oauthCatalog.find((item) => item.source === event.target.value); setOauthSource(event.target.value); if (entry) { setName(entry.label); setBaseUrl(entry.base_url ?? ''); setProtocol(entry.protocol ?? 'chat'); setModels(entry.models ?? '') } }} className={inputClass}><option value="">Selecione uma fonte</option>{filteredOauthCatalog.map((entry) => <option key={entry.id} value={entry.source}>{entry.label}</option>)}</select></label>
            {filteredOauthCatalog.length === 0 && <p role="status" className="text-xs text-muted">Nenhuma fonte OAuth corresponde à busca. Limpe o campo para ver todas as fontes.</p>}
            <p className="text-xs text-muted">A sessão local só será lida depois de salvar o perfil e autorizar essa fonte. Para fontes que exigem URL ou modelos específicos, preencha os campos abaixo. Nenhuma credencial OAuth é copiada para o Parallax durante a criação.</p>
          </>}
          <label className="block space-y-1 text-sm">Nome<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>
          <label className="block space-y-1 text-sm">URL base<input required type="url" maxLength={2048} placeholder="https://api.example.com/v1" value={baseUrl} onChange={(e) => { setBaseUrl(e.target.value); clearProbeResults() }} className={inputClass} /></label>
          {(editingAuth === 'api_key' || editingAuth === 'cookie') && <label className="block space-y-1 text-sm">{editingAuth === 'cookie' ? 'Cookie de sessão' : 'Chave de API'}<input required={!editingName} type="password" autoComplete="new-password" maxLength={editingAuth === 'cookie' ? 32768 : 16384} placeholder={editingName ? 'Credencial salva · em branco mantém' : ''} value={apiKey} onChange={(e) => { setApiKey(e.target.value); clearProbeResults() }} className={inputClass} /></label>}
          {editingAuth === 'cookie' && <div className="space-y-1"><Button type="button" variant="secondary" disabled={busy || runtime !== 'desktop'} onClick={() => void openCookieEditor()}>Instalar Cookie Editor</Button><p className="text-xs text-muted">Use somente em endpoints compatíveis. O cookie fica no keyring do sistema e não é gravado no arquivo de configuração.</p></div>}
          <label className="block space-y-1 text-sm">Protocolo<select value={protocol} onChange={(event) => setProtocol(event.target.value)} className={inputClass}><option value="chat">OpenAI Chat Completions</option><option value="responses">OpenAI Responses</option><option value="anthropic">Anthropic Messages</option></select></label>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="provider-bridge-models" className="text-sm">Modelos <span className="text-xs text-muted">um por linha: id|nome</span></label>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" disabled={busy || runtime !== 'desktop' || !baseUrl || !canProbeProvider} onClick={() => void testProviderConnection()}>Testar conexão</Button>
                <Button type="button" variant="secondary" disabled={busy || runtime !== 'desktop' || !baseUrl || !canProbeProvider} onClick={() => void fetchModels()}>Buscar modelos</Button>
              </div>
            </div>
            <textarea id="provider-bridge-models" required rows={4} maxLength={32768} value={models} onChange={(e) => setModels(e.target.value)} className={inputClass} />
            <p className="text-xs text-muted">Busca e teste usam GET /models. Não enviam prompts nem executam inferência. Redirecionamentos são recusados.</p>
            {discoveryMessage && <p role="status" className="text-xs text-ok">{discoveryMessage}</p>}
            {connectionMessage && <p role="status" className="text-xs text-ok">{connectionMessage}</p>}
          </div>
          {discoveredModels.length > 0 && (
            <div className="space-y-2 rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Escolha os modelos para importar</span>
                <div className="flex gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={onlyFreeModels} onChange={(event) => setOnlyFreeModels(event.target.checked)} />Só gratuitos</label>
                  <Button type="button" variant="secondary" disabled={!visibleModels.length} onClick={() => setSelectedModels(current => selectVisibleBridgeModels(current, visibleModels))}>Selecionar visíveis</Button>
                  <Button type="button" variant="secondary" disabled={!selectedModels.length} onClick={applySelectedModels}>Adicionar selecionados</Button>
                </div>
              </div>
              <label className="block text-xs text-muted">Buscar modelo por nome ou ID
                <input type="search" value={modelSearch} onChange={event => setModelSearch(event.target.value)} className={inputClass} />
              </label>
              {!visibleModels.length && <p role="status" className="text-xs text-muted">Nenhum modelo corresponde aos filtros.</p>}
              <ul className="max-h-52 divide-y divide-line overflow-auto">
                {visibleModels.map((model) => (
                  <li key={model.id} className="py-1.5">
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={selectedModels.includes(model.id)} onChange={(event) => setSelectedModels((current) => event.target.checked ? [...new Set([...current, model.id])] : current.filter((id) => id !== model.id))} />
                      <span className="min-w-0 flex-1 truncate">{model.label}</span>
                      {model.free && <span className="text-ok">Gratuito</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2"><Button type="submit" disabled={busy}>Salvar perfil local</Button><Button variant="secondary" type="button" disabled={busy} onClick={cancelProviderForm}>Cancelar</Button></div>
          </fieldset>
        </form>
      )}

      {dshProviders && (
        <section aria-label="Importação do DeepSeek Harness" className="space-y-3 rounded-xl border border-line p-4">
          <div>
            <h3 className="text-sm font-medium">Perfis encontrados no DeepSeek Harness</h3>
            <p className="mt-1 text-xs text-muted">A leitura acontece somente após clicar em localizar. Importa URL, modelos e o nome da variável de ambiente; não lê nem copia o valor da chave e não consulta os endpoints.</p>
          </div>
          {dshProviders.length ? dshProviders.map((provider) => (
            <label key={provider.name} className="flex items-start gap-2 border-t border-line pt-3 text-sm">
              <input type="checkbox" className="mt-1" checked={selectedDshProviders.includes(provider.name)} disabled={busy || provider.already || provider.model_count === 0} onChange={(event) => setSelectedDshProviders((current) => event.target.checked ? [...current, provider.name] : current.filter((name) => name !== provider.name))} />
              <span className="min-w-0 flex-1"><span className="font-medium">{provider.display}</span><span className="mt-1 block truncate text-xs text-muted">{provider.base_url} · {provider.model_count} modelos{provider.env_key ? ` · variável ${provider.env_key}${provider.env_available ? ' configurada' : ' ausente'}` : ' · sem chave de ambiente'}</span></span>
              {provider.already && <span className="text-xs text-muted">Já importado</span>}
              {!provider.model_count && <span className="text-xs text-muted">Sem modelos</span>}
            </label>
          )) : <p className="text-sm text-muted">Nenhum perfil compatível encontrado.</p>}
          <label className="flex items-start gap-2 text-sm text-muted"><input type="checkbox" checked={dshDiscoverModels} disabled={busy} onChange={event => setDshDiscoverModels(event.target.checked)} /> Consultar os provedores para atualizar os modelos durante a importação</label>
          <div className="flex gap-2"><Button disabled={busy || !selectedDshProviders.length} onClick={() => void importDshProfiles()}>Importar selecionados</Button><Button variant="secondary" disabled={busy} onClick={() => { setDshProviders(null); setSelectedDshProviders([]) }}>Fechar</Button></div>
        </section>
      )}
    </section>
  )
}
