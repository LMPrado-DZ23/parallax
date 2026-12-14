import { useState } from 'react'
import { CircleCheck, ExternalLink, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react'
import { REPO_URL, RUN_LOCALLY_URL, bridge, hasBackend, openExternal } from '../../lib/platform'
import { adapterFor } from '../../lib/providers'
import { CHATGPT_USAGE_URL } from '../../lib/providers/chatgpt'
import type { ProviderConfig } from '../../lib/types'
import { providerReady, useStore } from '../../store'
import { Button, SettingRow, Switch, cn } from '../ui'
import { ModelList, StatusLine, type Status } from './ProviderParts'

/** The black-on-light / white-on-dark button OpenAI's guidelines ask for. */
function ContinueWithChatGPT({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 items-center justify-center rounded-full bg-fg px-5 text-sm font-medium text-app transition-opacity hover:opacity-85 disabled:opacity-40"
    >
      Continuar com o ChatGPT
    </button>
  )
}

export function ChatGPTEditor({ provider }: { provider: ProviderConfig }) {
  const account = useStore((s) => s.chatgptAccounts[provider.id])
  const savedKeys = useStore((s) => s.savedKeys)
  const settings = useStore((s) => s.settings)
  const chatgptAccounts = useStore((s) => s.chatgptAccounts)
  const updateProvider = useStore((s) => s.updateProvider)
  const removeProvider = useStore((s) => s.removeProvider)
  const refreshChatGPT = useStore((s) => s.refreshChatGPT)
  const setProviderModels = useStore((s) => s.setProviderModels)
  const setWelcomeOpen = useStore((s) => s.setChatGPTWelcomeOpen)
  const [busy, setBusy] = useState<'signin' | 'signout' | 'models' | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const ready = providerReady({ savedKeys, settings, chatgptAccounts }, provider)

  const fetchModels = async () => {
    setBusy('models')
    setStatus({ kind: 'info', text: 'Carregando os modelos do seu plano…' })
    try {
      const models = await adapterFor('chatgpt').listModels(provider)
      setProviderModels(provider.id, models)
      setStatus({ kind: 'ok', text: `Found ${models.length} model${models.length === 1 ? '' : 's'} on your plan.` })
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(null)
    }
  }

  const signIn = async (enablePlan = false) => {
    if (!bridge) return
    setBusy('signin')
    setStatus({ kind: 'info', text: 'Conclua o login na aba do navegador que acabou de abrir.' })
    try {
      const result = await bridge.chatgpt.signIn(provider.id, { enablePlan })
      await refreshChatGPT()
      if (result.status === 'signed-in') {
        if (result.account.planEnabled) {
          setBusy(null)
          await fetchModels()
          if (!useStore.getState().settings.chatgptWelcomeSeen) setWelcomeOpen(true)
        } else {
          setStatus({
            kind: 'info',
            text: "Você está conectado, mas o Parallax não tem permissão para usar seu plano ChatGPT. Habilite o uso do plano para conversar.",
          })
        }
      } else if (result.status === 'declined') {
        setStatus({ kind: 'info', text: 'O login foi cancelado no navegador. Nada foi alterado.' })
      } else if (result.status === 'cancelled') {
        setStatus(null)
      } else {
        setStatus({ kind: 'error', text: result.message })
      }
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy((b) => (b === 'signin' ? null : b))
    }
  }

  const signOut = async () => {
    if (!bridge) return
    setBusy('signout')
    try {
      const { revoked } = await bridge.chatgpt.signOut(provider.id)
      await refreshChatGPT()
      setStatus(
        revoked
          ? { kind: 'info', text: 'Sessão do ChatGPT encerrada.' }
          : {
              kind: 'info',
              text: "Sessão encerrada neste computador, mas a OpenAI não confirmou. Você pode desconectar o Parallax nas configurações do ChatGPT.",
            },
      )
    } finally {
      setBusy(null)
    }
  }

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
          <p className="text-sm text-muted">Entre com o ChatGPT. As respostas passam pela API Responses da OpenAI.</p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <span className="text-sm text-muted">Ativado</span>
          <Switch label="Ativado" checked={provider.enabled} onChange={(v) => updateProvider(provider.id, { enabled: v })} />
        </div>
      </div>

      <div className="rounded-2xl border border-line p-5">
        <div className="text-base font-semibold">Usar seu plano ChatGPT</div>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Converse no Parallax usando o uso incluído no seu plano ChatGPT Plus ou Pro, em vez de pagar por uma chave de API. O Parallax
          não vê suas conversas no ChatGPT nem outros dados da sua conta.
        </p>

        {!hasBackend ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm leading-relaxed text-muted">
              OpenAI only allows this sign-in for apps that run on your own computer, so it can't work on this website. Use the
              Windows app, or run the web version on your computer and open it in your browser.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => openExternal(`${REPO_URL}/releases/latest`)}>
                Baixar o aplicativo desktop <ExternalLink className="size-3.5" />
              </Button>
              <Button onClick={() => openExternal(RUN_LOCALLY_URL)}>
                Execute no seu computador <ExternalLink className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : busy === 'signin' ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 text-sm text-muted">
              <LoaderCircle className="size-4 animate-spin" /> Aguardando você concluir no navegador…
            </span>
            <Button size="sm" variant="ghost" onClick={() => void bridge?.chatgpt.cancelSignIn()}>
              Cancel
            </Button>
          </div>
        ) : account?.signedIn ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">Conectado como</span>
              <span className="font-medium">{account.email ?? 'sua conta do ChatGPT'}</span>
              {account.planEnabled ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                  <CircleCheck className="size-3.5" /> Usando o plano ChatGPT
                </span>
              ) : (
                <span className="rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-medium text-warn">Uso do plano não habilitado</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {!account.planEnabled && (
                <Button variant="primary" onClick={() => void signIn(true)}>
                  Habilitar uso do plano ChatGPT
                </Button>
              )}
              <Button onClick={() => openExternal(CHATGPT_USAGE_URL)}>
                Gerenciar uso <ExternalLink className="size-3.5" />
              </Button>
              <Button variant="ghost" onClick={() => void signOut()} disabled={busy !== null}>
                {busy === 'signout' && <LoaderCircle className="size-4 animate-spin" />}
                Sign out
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {account?.needsSignIn && (
              <p className="text-sm text-warn">Seu login do ChatGPT expirou ou foi desconectado. Entre novamente para continuar conversando.</p>
            )}
            <ContinueWithChatGPT onClick={() => void signIn()} disabled={busy !== null} />
          </div>
        )}

        <p className="mt-4 text-xs leading-relaxed text-subtle">
          O uso conta para os limites do seu plano e para qualquer limite semanal que você definir para o Parallax nas configurações do ChatGPT. No Plus, um
          limite de cinco horas é compartilhado por todos os aplicativos que usam seu plano. Temperatura e limite de saída não se aplicam ao uso do plano, então
          o Parallax não os envia.
        </p>
      </div>

      <StatusLine status={status} />

      <div className={cn('space-y-2', !account?.signedIn && 'opacity-60')}>
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium">Modelos do seu plano</div>
          <Button size="sm" onClick={() => void fetchModels()} disabled={busy !== null || !ready}>
            {busy === 'models' ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Refresh models
          </Button>
        </div>
        <ModelList provider={provider} />
      </div>

      <SettingRow title="Mostrar resumos de raciocínio" description="Exibe um resumo do raciocínio do modelo acima da resposta, quando o modelo oferece um.">
        <Switch label="Mostrar resumos de raciocínio" checked={provider.thinking !== false} onChange={(v) => updateProvider(provider.id, { thinking: v })} />
      </SettingRow>

      <div className="flex justify-end border-t border-line pt-4">
        <Button
          variant="danger"
          onClick={() => {
      if (window.confirm(`Remover ${provider.name}? Você será desconectado do ChatGPT no Parallax.`)) removeProvider(provider.id)
          }}
        >
          <Trash2 className="size-4" /> Remover provedor
        </Button>
      </div>
    </div>
  )
}
