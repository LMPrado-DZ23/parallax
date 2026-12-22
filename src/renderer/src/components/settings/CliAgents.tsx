import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { CliAgentInfo } from '../../../../shared/bridge'
import { bridge } from '../../lib/platform'
import type { ProviderConfig } from '../../lib/types'
import { useStore } from '../../store'
import { Button, SettingRow, cn } from '../ui'

const NONE: string[] = []

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function useLogin() {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const login = async (cliId: string) => {
    const api = bridge?.cliAgents
    if (!api) return
    setBusy(true)
    setError(null)
    try {
      await api.login(cliId)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return { login, busy, error }
}

/** Opt-in: one short turn that confirms this CLI version cannot read files outside its folder. */
function SelfCheck({ info }: { info: CliAgentInfo }) {
  const scan = useStore((s) => s.scanCliAgents)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (info.id === 'ollama' || !info.installed || (!info.usable && !info.check)) return null
  const run = async () => {
    const api = bridge?.cliAgents
    if (!api) return
    setBusy(true)
    setError(null)
    try {
      await api.selfCheck(info.id)
      await scan(true)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {info.check?.status === 'ok' ? (
        <span className="text-ok">Segurança desta versão verificada em {new Date(info.check.at).toLocaleDateString('pt-BR')}</span>
      ) : info.check?.status === 'leak' ? (
        <span className="text-danger">Esta versão falhou na verificação de segurança ({new Date(info.check.at).toLocaleDateString('pt-BR')}); uma nova versão da CLI será verificada de novo</span>
      ) : (
        <>
          <span className="text-subtle">Versão ainda não verificada.</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run()} title="Gasta uma pergunta curta da cota desta CLI">
            {busy ? 'Verificando…' : 'Verificar segurança (gasta uma pergunta)'}
          </Button>
        </>
      )}
      {error && <span className="text-danger">{error}</span>}
    </div>
  )
}

function statusLabel(info: CliAgentInfo): string {
  if (!info.installed) return 'Não encontrada'
  return info.usable ? 'Pronta' : 'Detectada, não usada'
}

/** Card of one provider backed by an installed CLI. */
export function CliAgentEditor({ provider }: { provider: ProviderConfig }) {
  const info = useStore((s) => s.cliAgents.find((c) => c.id === provider.cliId))
  const updateProvider = useStore((s) => s.updateProvider)
  const removeProvider = useStore((s) => s.removeProvider)
  const scan = useStore((s) => s.scanCliAgents)
  const { login, busy, error } = useLogin()

  if (!bridge?.cliAgents) {
    return (
      <SettingRow title={provider.name} description="As IAs por linha de comando só funcionam no aplicativo desktop.">
        <span className="text-xs text-muted">Indisponível aqui</span>
      </SettingRow>
    )
  }

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-lg font-semibold">{provider.name}</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Usa a {info?.name ?? 'CLI'} instalada nesta máquina para gerar respostas no chat, com o login dela. Sem chave no Parallax.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-subtle">
          Este adaptador é somente de resposta textual. Ele não executa tarefas no projeto nem concede acesso ao workspace; missões de agente usam o fluxo próprio de execução e revisão.
        </p>
      </div>
      <SettingRow
        title="Nesta máquina"
        description={
          !info
            ? 'Procurando a CLI instalada…'
            : info.installed
              ? `Versão ${info.version ?? '?'} · ${info.path ?? ''}`
              : 'Não encontrada nesta máquina. Instale a CLI e volte para esta janela.'
        }
      >
        <div className="flex items-center gap-2">
          <span className={cn('inline-flex size-2 rounded-full', info?.usable ? 'bg-ok' : 'bg-line')} aria-hidden="true" />
          <span className="text-xs text-muted">{info ? statusLabel(info) : 'Procurando…'}</span>
          {info?.canLogin && (
            <Button size="sm" variant="primary" disabled={busy || !info.installed} onClick={() => void login(info.id)}>
              {busy ? 'Abrindo…' : 'Conectar'}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => void scan(true)} aria-label="Procurar de novo">
            <RefreshCw className="size-4" />
          </Button>
        </div>
      </SettingRow>
      {info?.installed && !info.usable && info.reason && <p className="text-xs leading-relaxed text-warn">{info.reason}</p>}
      {info && <SelfCheck info={info} />}
      {info && <p className="text-xs leading-relaxed text-subtle">Consumo: {info.billing}</p>}
      <p className="text-xs leading-relaxed text-subtle">
        Cada fala roda a CLI em modo só leitura, numa pasta temporária vazia, sem ferramentas nem servidores MCP. O Parallax não lê nem guarda o
        login dela: “Conectar” abre um terminal com o login oficial da própria CLI. Se ela não estiver logada, a fala mostra o erro, sem trocar
        de IA. Se a CLI guardar uma cópia da conversa no seu perfil, o Parallax apaga essa cópia ao fim de cada fala.
      </p>
      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        {provider.enabled ? (
          <Button size="sm" variant="ghost" onClick={() => updateProvider(provider.id, { enabled: false })}>
            Desativar no Parallax
          </Button>
        ) : (
          <Button size="sm" onClick={() => updateProvider(provider.id, { enabled: true })}>
            Ativar no Parallax
          </Button>
        )}
        <Button
          size="sm"
          variant="danger"
          onClick={() => {
            if (window.confirm(`Remover ${provider.name}? A detecção automática não vai adicioná-la de novo; dá para voltar em "IAs pelo terminal (CLI)".`)) {
              removeProvider(provider.id)
            }
          }}
        >
          Remover
        </Button>
      </div>
    </div>
  )
}

/** Everything detection found (and did not find), with the reason for each. */
export function CliAgentsPanel({ onSelect }: { onSelect: (providerId: string) => void }) {
  const list = useStore((s) => s.cliAgents)
  const providers = useStore((s) => s.providers)
  // A stable empty list: a new [] from the selector would re-render forever.
  const dismissed = useStore((s) => s.settings.cliDismissed) ?? NONE
  const updateSettings = useStore((s) => s.updateSettings)
  const scan = useStore((s) => s.scanCliAgents)
  const [scanning, setScanning] = useState(false)
  const { login, busy, error } = useLogin()

  const rescan = async () => {
    setScanning(true)
    try {
      await scan(true)
    } finally {
      setScanning(false)
    }
  }

  useEffect(() => {
    void rescan()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!bridge?.cliAgents) {
    return <p className="text-sm text-muted">As IAs por linha de comando só funcionam no aplicativo desktop.</p>
  }

  const restore = async (id: string) => {
    updateSettings({ cliDismissed: dismissed.filter((d) => d !== id) })
    await scan(true)
  }

  const installed = list.filter((c) => c.installed)
  const missing = list.filter((c) => !c.installed)

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">IAs pelo terminal (CLI)</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            O Parallax procura sozinho CLIs para uso como provedores de resposta no chat e adiciona cada uma que pode rodar com segurança. A
            busca roda ao abrir o app e quando a janela volta ao foco; só lê a versão e a ajuda de cada uma, sem gastar cota.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-subtle">
            Encontrar ou conectar uma CLI aqui não habilita execução de tarefas no projeto. Missões exigem um adaptador de tarefa ou perfil de agente verificado e autorização própria no painel de missões.
          </p>
        </div>
        <Button size="sm" className="shrink-0 whitespace-nowrap" onClick={() => void rescan()} disabled={scanning}>
          <RefreshCw className={cn('size-4', scanning && 'animate-spin')} /> Procurar de novo
        </Button>
      </div>

      {list.length === 0 && <p className="text-sm text-muted">{scanning ? 'Procurando…' : 'Nenhum resultado ainda.'}</p>}

      <ul className="space-y-2">
        {installed.map((info) => {
          const provider = providers.find((p) => p.kind === 'cli-agent' && p.cliId === info.id) ??
            (info.id === 'ollama' ? providers.find((p) => p.presetId === 'ollama') : undefined)
          const removed = dismissed.includes(info.id)
          return (
            <li key={info.id} className="rounded-xl border border-line px-4 py-3">
              <div className="flex items-center gap-3">
                <span className={cn('size-2 shrink-0 rounded-full', info.usable || provider ? 'bg-ok' : 'bg-warn')} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {info.name} <span className="font-normal text-subtle">· {info.vendor}{info.version ? ` · ${info.version}` : ''}</span>
                  </p>
                  {!info.usable && info.reason && <p className="mt-0.5 text-xs leading-relaxed text-muted">{info.reason}</p>}
                  <SelfCheck info={info} />
                </div>
                {info.canLogin && info.usable && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void login(info.id)}>
                    Conectar
                  </Button>
                )}
                {provider ? (
                  <Button size="sm" onClick={() => onSelect(provider.id)}>
                    Abrir
                  </Button>
                ) : removed ? (
                  <Button size="sm" onClick={() => void restore(info.id)}>
                    Usar de novo
                  </Button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>

      {error && <p className="text-xs text-danger">{error}</p>}

      {missing.length > 0 && (
        <details className="rounded-xl border border-line px-4 py-3">
          <summary className="cursor-pointer text-sm text-muted">Não encontradas neste computador ({missing.length})</summary>
          <p className="mt-2 text-xs leading-relaxed text-subtle">
            {missing.map((info) => `${info.name} (${info.vendor})`).join(' · ')}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-subtle">Instale qualquer uma e volte para esta janela; se ela não aparecer, feche e abra o Parallax de novo. Só as que passam na checagem de só leitura viram IA.</p>
        </details>
      )}
    </div>
  )
}
