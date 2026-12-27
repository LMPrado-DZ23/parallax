import { ArrowUpRight, Cpu, KeyRound, PanelLeftOpen, PlugZap, RefreshCw } from 'lucide-react'
import { providerReady, useStore } from '../store'
import { Button, cn } from './ui'
import { ClaudeCodeDestination } from './ClaudeCodeDestination'
import { ClaudeDesktopDestination } from './ClaudeDesktopDestination'

function connectionMethod(provider: ReturnType<typeof useStore.getState>['providers'][number]): string {
  if (provider.oauth) return 'OAuth'
  if (provider.kind === 'claude-code' || provider.kind === 'cli-agent') return 'CLI'
  if (provider.kind === 'demo') return 'Demonstração'
  return provider.requiresKey ? 'API key' : 'Conta'
}

export function InferencePanel() {
  const state = useStore()
  const providers = state.providers
  const readyProviders = providers.filter((provider) => provider.kind !== 'demo' && providerReady(state, provider))
  const modelCount = providers.reduce((total, provider) => total + provider.models.filter((model) => !model.hidden).length, 0)
  const methods = Array.from(new Set(readyProviders.map(connectionMethod)))
  const openSettings = state.openSettings
  const toggleSidebar = state.toggleSidebar

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-app">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-4 py-5 md:px-7">
        <div>
          {!state.sidebarOpen && <Button size="sm" variant="ghost" className="mb-2 sm:hidden" onClick={toggleSidebar}><PanelLeftOpen className="size-4" /> Navegação</Button>}
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Parallax · modelos e conexões</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">Inferência</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Gerencie provedores, modelos e rotas de inferência sem misturar acesso ao projeto ou execução de agentes.</p>
        </div>
        <Button onClick={() => openSettings('providers')}>
          <KeyRound className="size-4" /> Gerenciar provedores
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-7 md:py-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <section className="rounded-xl border border-line bg-surface p-4" aria-label="Provedores configurados para uso">
            <p className="text-xs text-muted">Configuração pronta para uso</p>
            <p className="mt-2 text-2xl font-semibold">{readyProviders.length}<span className="text-sm font-normal text-muted"> / {providers.filter((provider) => provider.kind !== 'demo').length}</span></p>
            <p className="mt-1 text-xs text-muted">Pronto permite tentar a chamada; não confirma disponibilidade externa.</p>
          </section>
          <section className="rounded-xl border border-line bg-surface p-4" aria-label="Modelos cadastrados">
            <p className="text-xs text-muted">Modelos cadastrados</p>
            <p className="mt-2 text-2xl font-semibold">{modelCount}</p>
            <p className="mt-1 text-xs text-muted">O catálogo pode depender de descoberta e atualização no provedor.</p>
          </section>
          <section className="rounded-xl border border-line bg-surface p-4" aria-label="Métodos prontos para uso">
            <p className="text-xs text-muted">Métodos prontos para uso</p>
            <p className="mt-2 truncate text-sm font-medium">{methods.length ? methods.join(' · ') : 'Nenhum método pronto'}</p>
            <p className="mt-1 text-xs text-muted">OAuth, API e CLI permanecem rotas com capacidades distintas.</p>
          </section>
        </div>

        <section className="mt-6 overflow-hidden rounded-xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Provedores</h2>
              <p className="mt-0.5 text-xs text-muted">Estado local das configurações do Parallax.</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => openSettings('providers')}>
              <RefreshCw className="size-3.5" /> Abrir configurações
            </Button>
          </div>
          <div className="divide-y divide-line">
            {providers.map((provider) => {
              const ready = providerReady(state, provider)
              const method = connectionMethod(provider)
              return (
                <button key={provider.id} type="button" onClick={() => openSettings('providers', provider.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  <span className={cn('size-2 shrink-0 rounded-full', ready ? 'bg-ok' : 'bg-warn')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{provider.name}</span>
                    <span className="mt-0.5 block text-xs text-muted">{method} · {provider.models.filter((model) => !model.hidden).length} modelos cadastrados</span>
                  </span>
                  <span className={cn('text-xs', ready ? 'text-ok' : 'text-muted')}>{ready ? 'Pronto para tentar' : 'Configurar'}</span>
                  <ArrowUpRight className="size-3.5 shrink-0 text-subtle" aria-hidden="true" />
                </button>
              )
            })}
            {providers.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted">Nenhum provedor cadastrado.</p>}
          </div>
        </section>

        <section className="mt-6 rounded-xl border border-line bg-surface p-4">
          <div className="flex items-start gap-3">
            <PlugZap className="mt-0.5 size-4 text-muted" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold">Destinos de inferência</h2>
              <p className="mt-1 text-xs text-muted">Um cliente só recebe uma rota depois que protocolo, autenticação e comportamento forem verificados para a versão usada.</p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <ClaudeCodeDestination />
            <ClaudeDesktopDestination />
            {[
              { name: 'Codex Desktop', detail: 'Aplicativo desktop · MCP/protocolo oficialmente suportado' },
            ].map((destination) => (
              <article key={destination.name} className="rounded-lg border border-line px-4 py-3">
                <div className="flex items-center gap-2">
                  <Cpu className="size-4 text-muted" aria-hidden="true" />
                  <h3 className="text-sm font-medium">{destination.name}</h3>
                  <span className="ml-auto rounded-full bg-hover px-2 py-1 text-[11px] text-muted">Não verificado</span>
                </div>
                <p className="mt-2 text-xs text-muted">{destination.detail}</p>
              </article>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Provedores por API/OAuth são rotas de inferência. CLIs são agentes executores/revisores via MCP/adaptador e não são tratadas como endpoints de modelo.</p>
        </section>
      </div>
    </main>
  )
}
