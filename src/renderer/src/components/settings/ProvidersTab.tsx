import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, KeyRound, LoaderCircle, Plus, RefreshCw, Share2, Terminal, Trash2 } from 'lucide-react'
import { removeKey, saveKey } from '../../lib/keys'
import { bridge, hasBackend, openExternal, runtime } from '../../lib/platform'
import { adapterFor } from '../../lib/providers'
import { DEMO_PROVIDER_ID, availablePresets, presetFor } from '../../lib/providers/presets'
import type { Effort, MaxTokensParam, ProviderConfig } from '../../lib/types'
import { providerReady, useStore } from '../../store'
import { Button, MenuItem, Popover, SettingRow, Switch, cn, inputClass } from '../ui'
import { ChatGPTEditor } from './ChatGPTEditor'
import { OAuthSection } from './OAuthSection'
import { ClaudeCodeEditor } from './ClaudeCodeEditor'
import { CliAgentEditor, CliAgentsPanel } from './CliAgents'
import { ModelList, StatusLine, type Status } from './ProviderParts'
import { ProviderBridgePanel } from './ProviderBridgePanel'

function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

function ProviderEditor({ provider }: { provider: ProviderConfig }) {
  const savedKeys = useStore((s) => s.savedKeys)
  const cliAgents = useStore((s) => s.cliAgents)
  const settings = useStore((s) => s.settings)
  const chatgptAccounts = useStore((s) => s.chatgptAccounts)
  const updateProvider = useStore((s) => s.updateProvider)
  const removeProvider = useStore((s) => s.removeProvider)
  const refreshKeys = useStore((s) => s.refreshKeys)
  const setProviderModels = useStore((s) => s.setProviderModels)
  const updateFeatures = useStore((s) => s.updateFeatures)
  const preset = presetFor(provider)
  const hasKey = provider.id in savedKeys
  const lockedOrigin = savedKeys[provider.id]
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl)
  const [keyDraft, setKeyDraft] = useState('')
  const [busy, setBusy] = useState<'key' | 'models' | null>(null)
  const [status, setStatus] = useState<Status>(null)

  useEffect(() => {
    setBaseUrl(provider.baseUrl)
    setKeyDraft('')
    setStatus(null)
  }, [provider.id, provider.baseUrl])

    if (provider.kind === 'chatgpt') return <ChatGPTEditor provider={provider} />
    if (provider.kind === 'claude-code') return <ClaudeCodeEditor provider={provider} />
    if (provider.kind === 'cli-agent') return <CliAgentEditor provider={provider} />
    if (provider.presetId === 'ai-bridge-gateway') {
      return (
        <div className="mx-auto max-w-2xl space-y-2 rounded-xl border border-line p-5">
          <h3 className="text-lg font-semibold">Gateway local Parallax</h3>
          <p className="text-sm leading-relaxed text-muted">A chave temporária e o endpoint deste provedor são geridos pelo serviço local. Edite os perfis e conecte modelos em Configurações → Provedores → Gateway integrado.</p>
        </div>
      )
    }

  if (provider.kind === 'demo') {
    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-lg font-semibold">{provider.name}</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            Three simulated models (Concise, Thorough and Skeptic) that answer with canned or templated text. They need no key and
            cost nothing, so you can try split view, broadcasting, comparison and group chats before connecting a real provider.
          </p>
        </div>
        <SettingRow title="Mostrar os modelos de demonstração" description="Desligue quando tiver provedores reais conectados.">
          <Switch label="Mostrar modelos de demonstração" checked={settings.features.demoProvider} onChange={(v) => updateFeatures({ demoProvider: v })} />
        </SettingRow>
      </div>
    )
  }

  const fetchModels = async (target: ProviderConfig = provider) => {
    setBusy('models')
    setStatus({ kind: 'info', text: 'Contatando o provedor…' })
    try {
      const models = await adapterFor(target.kind).listModels(target)
      setProviderModels(target.id, models)
      setStatus({
        kind: 'ok',
        text: `Conectado. ${models.length} modelo${models.length === 1 ? '' : 's'} encontrado${models.length === 1 ? '' : 's'}.`
      })
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(null)
    }
  }

  const commitBaseUrl = () => {
    const clean = baseUrl.trim().replace(/\/+$/, '')
    if (clean === provider.baseUrl) return
    if (clean && !originOf(clean)) {
      setStatus({ kind: 'error', text: 'Essa URL base não é válida.' })
      return
    }
    updateProvider(provider.id, { baseUrl: clean })
  }

  const storeKey = async () => {
    const key = keyDraft.trim()
    if (!key) return
    const url = baseUrl.trim().replace(/\/+$/, '')
    if (!originOf(url)) {
      setStatus({ kind: 'error', text: 'Defina uma URL base válida antes de salvar a chave.' })
      return
    }
    setBusy('key')
    try {
      if (url !== provider.baseUrl) updateProvider(provider.id, { baseUrl: url })
      await saveKey(provider.id, key, url)
      await refreshKeys()
      setKeyDraft('')
      setBusy(null)
      await fetchModels({ ...provider, baseUrl: url })
    } catch (err) {
      setBusy(null)
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    }
  }

  const forgetKey = async () => {
    await removeKey(provider.id)
    await refreshKeys()
    setStatus({ kind: 'info', text: 'Chave removida.' })
  }

  const currentOrigin = originOf(provider.baseUrl)
  const keyLockedElsewhere = hasBackend && hasKey && lockedOrigin && currentOrigin && lockedOrigin !== currentOrigin
  const firstParty = provider.kind === 'anthropic' && provider.baseUrl === 'https://api.anthropic.com'

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <input
            value={provider.name}
            onChange={(e) => updateProvider(provider.id, { name: e.target.value })}
            className="w-full rounded-md bg-transparent text-lg font-semibold outline-none focus:bg-sidebar"
            aria-label="Nome do provedor"
          />
          <p className="text-sm text-muted">
            {preset?.description}{' '}
            {provider.kind === 'anthropic' ? 'API Messages da Anthropic.' : 'API Chat Completions compatível com OpenAI.'}
          </p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <span className="text-sm text-muted">Ativado</span>
          <Switch label="Ativado" checked={provider.enabled} onChange={(v) => updateProvider(provider.id, { enabled: v })} />
        </div>
      </div>

      {runtime === 'web' && preset?.browserSupport === 'no' && (
        <StatusLine status={{ kind: 'error', text: 'Este provedor não aceita requisições de páginas web. Use o aplicativo desktop para ele.' }} />
      )}
      {runtime === 'web' && preset?.browserSupport === 'unknown' && (
        <StatusLine
          status={{
            kind: 'info',
            text: 'Este provedor pode bloquear requisições de páginas web (CORS). Se falhar aqui, ainda funcionará no aplicativo desktop.',
          }}
        />
      )}

      <div className="space-y-1.5">
        <div className="text-sm font-medium">URL base</div>
        <input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          onBlur={commitBaseUrl}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          placeholder={provider.kind === 'anthropic' ? 'https://api.anthropic.com' : 'https://example.com/v1'}
          className={cn(inputClass, 'font-mono text-[13px]')}
        />
        {keyLockedElsewhere && (
          <p className="text-xs text-warn">
            The saved key is locked to {lockedOrigin}. Save the key again to use it with this URL.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium">
            Chave de API{' '}
            {!provider.requiresKey && <span className="font-normal text-subtle">(not needed for this provider)</span>}
          </div>
          {preset?.keyUrl && (
            <button
              type="button"
              onClick={() => openExternal(preset.keyUrl!)}
              className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
            >
              Obter uma chave <ExternalLink className="size-3" />
            </button>
          )}
        </div>
        {provider.requiresKey &&
          (hasKey ? (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-sidebar px-3 py-2 text-sm">
              <KeyRound className="size-4 text-ok" />
              <span className="flex-1 text-muted">
                Saved {runtime === 'desktop' ? '(criptografada neste computador)' : runtime === 'local' ? '(pelo Parallax neste computador)' : '(neste navegador)'}
              </span>
              <Button size="sm" variant="ghost" onClick={() => void forgetKey()}>
                Remover
              </Button>
            </div>
          ) : null)}
        {provider.requiresKey && (
          <div className="flex gap-2">
            <input
              type="password"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void storeKey()}
              placeholder={hasKey ? 'Cole uma nova chave para substituir a salva' : 'Cole sua chave de API'}
              autoComplete="off"
              spellCheck={false}
              className={cn(inputClass, 'font-mono text-[13px]')}
            />
            <Button variant="primary" onClick={() => void storeKey()} disabled={!keyDraft.trim() || busy !== null}>
              {busy === 'key' && <LoaderCircle className="size-4 animate-spin" />}
              Salvar
            </Button>
          </div>
        )}
      </div>

      <OAuthSection provider={provider} />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium">Modelos</div>
          <Button
            size="sm"
            onClick={() => void fetchModels()}
            disabled={busy !== null || !providerReady({ savedKeys, settings, chatgptAccounts, cliAgents }, provider)}
            title="Buscar a lista de modelos (também testa a conexão)"
          >
            {busy === 'models' ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Buscar modelos
          </Button>
        </div>
        <StatusLine status={status} />
        <ModelList provider={provider} />
      </div>

      {provider.kind === 'anthropic' && (
        <div>
          <div className="text-sm font-medium">Opções do Claude</div>
          <SettingRow
            title="Mostrar raciocínio"
            description="Exibe um resumo do raciocínio do modelo acima da resposta, para modelos que pensam antes de responder."
          >
            <Switch label="Mostrar raciocínio" checked={provider.thinking !== false} onChange={(v) => updateProvider(provider.id, { thinking: v })} />
          </SettingRow>
          <SettingRow title="Esforço" description="Quanto o modelo pensa antes de responder. Mais alto é mais lento e usa mais tokens.">
            <select
              value={provider.effort ?? ''}
              onChange={(e) => updateProvider(provider.id, { effort: e.target.value as Effort })}
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
            >
              <option value="">Padrão do modelo</option>
              <option value="low">Baixo</option>
              <option value="medium">Médio</option>
              <option value="high">Alto</option>
              <option value="xhigh">Muito alto</option>
              <option value="max">Máximo</option>
            </select>
          </SettingRow>
          {firstParty && (
            <SettingRow
              title="Alternativa após pedido recusado"
              description="Se o sistema de segurança de um modelo Claude compatível recusar um pedido, a API tenta novamente em um modelo alternativo dentro da mesma chamada. Essas respostas são identificadas com o modelo que as escreveu."
            >
              <Switch
                label="Alternativa em recusa"
                checked={provider.refusalFallback !== false}
                onChange={(v) => updateProvider(provider.id, { refusalFallback: v })}
              />
            </SettingRow>
          )}
        </div>
      )}

      {provider.kind === 'openai' && (
        <div>
          <div className="text-sm font-medium">Compatibilidade</div>
          <SettingRow
            title="Limite de tokens de saída"
            description="Se envia o ajuste de máximo de tokens de saída e em qual campo. Modelos OpenAI mais novos usam max_completion_tokens."
          >
            <select
              value={provider.maxTokensParam ?? 'none'}
              onChange={(e) => updateProvider(provider.id, { maxTokensParam: e.target.value as MaxTokensParam })}
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
            >
              <option value="none">Não enviar</option>
              <option value="max_tokens">max_tokens</option>
              <option value="max_completion_tokens">max_completion_tokens</option>
            </select>
          </SettingRow>
          <SettingRow
            title="Solicitar uso de tokens"
            description="Pede contagens exatas de tokens no fim de cada resposta (stream_options). Desligue se o servidor rejeitar."
          >
            <Switch label="Solicitar uso de tokens" checked={!!provider.includeUsage} onChange={(v) => updateProvider(provider.id, { includeUsage: v })} />
          </SettingRow>
          <SettingRow title="Filtro de modelos" description="Expressão regular aplicada aos ids de modelos buscados. Deixe vazio para manter todos.">
            <input
              value={provider.modelFilter ?? ''}
              onChange={(e) => updateProvider(provider.id, { modelFilter: e.target.value || undefined })}
              placeholder="ex.: ^gpt-"
              className={cn(inputClass, 'h-8 w-56 py-1 font-mono text-xs')}
            />
          </SettingRow>
        </div>
      )}

      <div className="flex justify-end border-t border-line pt-4">
        <Button
          variant="danger"
          onClick={() => {
            if (window.confirm(`Remover ${provider.name}? A chave salva também será apagada.`)) removeProvider(provider.id)
          }}
        >
          <Trash2 className="size-4" /> Remover provedor
        </Button>
      </div>
    </div>
  )
}

const CLI_PANEL = '__cli__'
const BRIDGE_PANEL = '__provider_bridge__'

export function ProvidersTab() {
  const providers = useStore((s) => s.providers)
  const cliAgents = useStore((s) => s.cliAgents)
  const savedKeys = useStore((s) => s.savedKeys)
  const settings = useStore((s) => s.settings)
  const chatgptAccounts = useStore((s) => s.chatgptAccounts)
  const addProvider = useStore((s) => s.addProvider)
  const requested = useStore((s) => s.settingsProviderId)
  const [selectedId, setSelectedId] = useState<string | null>(requested)
  useEffect(() => {
    if (requested) setSelectedId(requested)
  }, [requested])
  const [adding, setAdding] = useState<HTMLElement | null>(null)
  // Providers that offer an official account connection (login) right now.
  const [loginPresets, setLoginPresets] = useState<Set<string>>(new Set())

  useEffect(() => {
    let alive = true
    void bridge?.oauth?.list().then((list) => {
      if (alive) setLoginPresets(new Set(list.filter((c) => c.ready).map((c) => c.providerId)))
    })
    return () => {
      alive = false
    }
  }, [])

  const selected = useMemo(
    () => providers.find((p) => p.id === selectedId) ?? providers.find((p) => p.kind !== 'demo') ?? providers[0],
    [providers, selectedId],
  )

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-56 shrink-0 flex-col border-r border-line">
        <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {bridge?.cliAgents && (
            <button
              type="button"
              onClick={() => setSelectedId(CLI_PANEL)}
              className={cn(
                'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm',
                selectedId === CLI_PANEL ? 'bg-hover' : 'hover:bg-hover',
              )}
            >
              <Terminal className="size-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">IAs pelo terminal (CLI)</span>
            </button>
          )}
          {bridge?.providerBridge && (
            <button
              type="button"
              onClick={() => setSelectedId(BRIDGE_PANEL)}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm', selectedId === BRIDGE_PANEL ? 'bg-hover' : 'hover:bg-hover')}
            >
              <Share2 className="size-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">Gateway integrado</span>
            </button>
          )}
          {providers.map((provider) => {
            const ready = providerReady({ savedKeys, settings, chatgptAccounts, cliAgents }, provider)
            return (
              <button
                key={provider.id}
                type="button"
                onClick={() => setSelectedId(provider.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm',
                  selectedId !== CLI_PANEL && selected?.id === provider.id ? 'bg-hover' : 'hover:bg-hover',
                )}
              >
                <span
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    !provider.enabled || (provider.id === DEMO_PROVIDER_ID && !settings.features.demoProvider)
                      ? 'bg-line'
                      : ready
                        ? 'bg-ok'
                        : 'bg-warn',
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{provider.name}</span>
              </button>
            )
          })}
        </div>
        <div className="border-t border-line p-2">
          <Button className="w-full" onClick={(e) => setAdding(e.currentTarget)}>
            <Plus className="size-4" /> Adicionar provedor
          </Button>
          <Popover anchor={adding} open={!!adding} onClose={() => setAdding(null)} className="max-h-96 w-72 overflow-y-auto">
            {availablePresets().map((preset) => (
              <MenuItem
                key={preset.id}
                onClick={() => {
                  setSelectedId(addProvider(preset.id))
                  setAdding(null)
                }}
              >
                <span className="flex w-full items-start gap-2">
                  <span className="block flex-1">
                    <span className="block">{preset.name}</span>
                    <span className="block text-xs text-subtle">{preset.description}</span>
                  </span>
                  {loginPresets.has(preset.id) && (
                    <span className="mt-0.5 shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                      login
                    </span>
                  )}
                </span>
              </MenuItem>
            ))}
          </Popover>
        </div>
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto p-6">
        {runtime === 'web' && (
          <div className="mb-5 rounded-xl border border-line bg-sidebar px-4 py-3 text-[13px] leading-relaxed text-muted">
            Você está usando a versão web. As chaves de API ficam no armazenamento deste navegador e vão direto para cada provedor, nunca para
            um servidor do Parallax (não existe um). Para a melhor proteção das chaves, use o aplicativo desktop.
          </div>
        )}
        {runtime === 'local' && (
          <div className="mb-5 rounded-xl border border-line bg-sidebar px-4 py-3 text-[13px] leading-relaxed text-muted">
            O Parallax está rodando neste computador. As chaves de API e os logins do ChatGPT ficam com o servidor local do Parallax, não no
            navegador, e as requisições saem dele direto para cada provedor.
          </div>
        )}
        {selectedId === BRIDGE_PANEL ? (
          <ProviderBridgePanel />
        ) : selectedId === CLI_PANEL ? (
          <CliAgentsPanel onSelect={setSelectedId} />
        ) : selected ? (
          <ProviderEditor key={selected.id} provider={selected} />
        ) : (
          <p className="text-sm text-muted">Nenhum provedor.</p>
        )}
      </div>
    </div>
  )
}
