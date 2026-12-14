import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, FastForward, Paperclip, Sparkles, Square, X } from 'lucide-react'
import type { AttachmentInfo } from '../../../shared/bridge'
import { continueGroup, sendPrompt, stop, synthesize } from '../lib/engine'
import { systemPromptFor } from '../lib/prompt'
import { openExternal } from '../lib/platform'
import { CHATGPT_USAGE_URL } from '../lib/providers/chatgpt'
import type { Session } from '../lib/types'
import { modelLabel, useFeatures, useStore } from '../store'
import { Dot, cn } from './ui'

function paneLabel(session: Session, providers: ReturnType<typeof useStore.getState>['providers']): string {
  if (session.kind === 'group') return `Grupo (${session.participants.length})`
  const p = session.participants[0]
  if (!p) return 'Sem modelo'
  return modelLabel(providers.find((x) => x.id === p.providerId), p.modelId)
}

function whyBlocked(session: Session | undefined): string | null {
  if (!session) return 'Abra uma conversa primeiro.'
  if (session.kind === 'chat' && session.participants.length === 0) return 'Escolha um modelo para esta conversa primeiro.'
  if (session.kind === 'group' && session.participants.filter((p) => !p.muted).length === 0) {
    return 'Adicione um modelo à conversa em grupo primeiro.'
  }
  return null
}

export function Composer() {
  const panes = useStore((s) => s.panes)
  const focusedPane = useStore((s) => s.focusedPane)
  const sessions = useStore((s) => s.sessions)
  const providers = useStore((s) => s.providers)
  const excluded = useStore((s) => s.excludedTargets)
  const running = useStore((s) => s.running)
  const sendOnEnter = useStore((s) => s.settings.sendOnEnter)
  const toggleTarget = useStore((s) => s.toggleTarget)
  const features = useFeatures()
  const [text, setText] = useState('')
  const [attachment, setAttachment] = useState<AttachmentInfo | null>(null)
  const [attachError, setAttachError] = useState<string | null>(null)
  const [attaching, setAttaching] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)

  const multi = panes.length > 1
  const broadcasting = multi && features.broadcast
  const focused = focusedPane && panes.includes(focusedPane) ? focusedPane : panes[0]
  const targets = broadcasting ? panes.filter((id) => !excluded[id]) : focused ? [focused] : []
  const busy = targets.filter((id) => running[id])
  const blocked = targets.map((id) => whyBlocked(sessions[id])).find(Boolean) ?? null
  const groupTargets = targets.filter((id) => {
    const s = sessions[id]
    return s?.kind === 'group' && s.messages.some((m) => m.role === 'assistant') && !running[id]
  })
  const canAttach = !!window.parallax?.attachments
  const canSend = (text.trim().length > 0 || !!attachment) && targets.length > 0 && busy.length === 0 && !blocked
  // OpenAI's guidelines ask apps to show when a request will use the ChatGPT plan.
  const chatgptProviders = new Set(providers.filter((p) => p.kind === 'chatgpt').map((p) => p.id))
  const usesPlan = targets.some((id) => sessions[id]?.participants.some((p) => !p.muted && chatgptProviders.has(p.providerId)))
  const settings = useStore((s) => s.settings)
  const focusSession = focused ? sessions[focused] : undefined
  const previewTarget = focusSession?.participants.find((p) => !p.muted)
  const preview = focusSession && previewTarget ? systemPromptFor(focusSession, previewTarget, settings) : undefined

  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`
    el.style.overflowY = el.scrollHeight > 260 ? 'auto' : 'hidden'
  }, [text])

  // Focus the box when the active chat changes.
  useLayoutEffect(() => {
    input.current?.focus()
  }, [focused])

  const send = () => {
    if (!canSend) return
    sendPrompt(text.trim() || 'Analise este projeto.', targets, attachment ?? undefined)
    setText('')
    setAttachment(null)
    setAttachError(null)
  }

  const pickAttachment = async () => {
    const picker = window.parallax?.attachments
    if (!picker || attaching) return
    setAttaching(true)
    setAttachError(null)
    try {
      const info = await picker.pick()
      if (info) setAttachment(info)
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : String(err))
    } finally {
      setAttaching(false)
    }
  }

  const focusedSession = focused ? sessions[focused] : undefined
  const placeholder =
    targets.length > 1
      ? `Mensagem para ${targets.length} conversas de uma vez`
      : focusedSession?.kind === 'group'
        ? 'Mensagem para o grupo (comece com @nome para escolher quem responde)'
        : focusedSession?.participants[0]
          ? `Mensagem para ${paneLabel(focusedSession, providers)}`
          : 'Mensagem'

  return (
    <div className={cn('shrink-0 px-4 pb-4 pt-2', multi ? 'w-full' : 'mx-auto w-full max-w-3xl')}>
      {broadcasting && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">Enviar para</span>
          {panes.map((id) => {
            const session = sessions[id]
            if (!session) return null
            const on = !excluded[id]
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggleTarget(id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors',
                  on ? 'border-accent/50 bg-accent-soft text-fg' : 'border-line text-subtle line-through',
                )}
              >
                <Dot color={session.participants[0]?.color ?? '#8f8f8f'} />
                {paneLabel(session, providers)}
              </button>
            )
          })}
        </div>
      )}
      <div className="rounded-3xl border border-line bg-surface p-2 shadow-sm focus-within:border-subtle">
        {attachment && (
          <div className="mb-1 flex items-center gap-2 rounded-xl border border-line bg-app px-2.5 py-1.5 text-xs">
            <Paperclip className="size-3.5 shrink-0 text-muted" />
            <span className="min-w-0 truncate font-medium text-fg">{attachment.name}</span>
            <span className="shrink-0 text-subtle">
              {attachment.fileCount} arquivo{attachment.fileCount === 1 ? '' : 's'}
              {attachment.omitted ? ` · ${attachment.omitted} ignorado${attachment.omitted === 1 ? '' : 's'}` : ''}
              {attachment.truncated ? ' · truncado' : ''}
            </span>
            <button
              type="button"
              aria-label="Remover anexo"
              onClick={() => setAttachment(null)}
              className="ml-auto shrink-0 rounded-md p-1 text-subtle hover:bg-hover hover:text-fg"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {attachError && <p className="mb-1 px-1 text-xs text-danger">{attachError}</p>}
        {preview && focusSession && (
          <details className="mb-1 px-2 text-[11px] text-subtle">
            <summary className="cursor-pointer select-none hover:text-fg">
              {focusSession.ignoreMaster ? 'Instrução mestre ignorada nesta conversa' : 'Instrução mestre ativa'} · ver prévia
            </summary>
            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-sidebar p-2 text-[11px] leading-relaxed text-muted">
              {preview}
            </pre>
          </details>
        )}
        <textarea
          ref={input}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && busy.length) {
              busy.forEach(stop)
              return
            }
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            if (e.ctrlKey || e.metaKey || (sendOnEnter && !e.shiftKey)) {
              e.preventDefault()
              send()
            }
          }}
          className="block max-h-[260px] w-full resize-none bg-transparent px-3 py-2 text-[15px] leading-relaxed outline-none placeholder:text-subtle"
        />
        <div className="flex items-center justify-between gap-2 pl-2">
          <div className="min-w-0 truncate text-xs text-subtle">
            {blocked ?? (busy.length ? 'Gerando… pressione Esc para parar' : sendOnEnter ? 'Enter envia, Shift+Enter quebra a linha' : 'Ctrl+Enter para enviar')}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Anexar projeto"
              title={canAttach ? 'Anexar projeto (.zip) ou arquivo de texto' : 'Anexos disponíveis no aplicativo desktop'}
              disabled={!canAttach || attaching}
              onClick={() => void pickAttachment()}
              className={cn(
                'inline-flex size-8 items-center justify-center rounded-full transition-colors hover:bg-hover hover:text-fg disabled:opacity-30',
                attachment ? 'text-accent' : 'text-muted',
              )}
            >
              <Paperclip className="size-4" />
            </button>
            {usesPlan && (
              <span className="mr-1 hidden items-center gap-1 text-xs text-muted sm:inline-flex">
                Usando o plano ChatGPT ·
                <button type="button" onClick={() => openExternal(CHATGPT_USAGE_URL)} className="text-accent hover:underline">
                  Gerenciar uso
                </button>
              </span>
            )}
            {groupTargets.length > 0 && busy.length === 0 && (
              <>
                <button
                  type="button"
                  title="Deixe os modelos conversarem por mais uma rodada"
                  onClick={() => groupTargets.forEach(continueGroup)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-muted hover:bg-hover hover:text-fg"
                >
                  <FastForward className="size-3.5" /> Continuar
                </button>
                <button
                  type="button"
                  title="Peça a um participante a versão final consolidada do debate"
                  onClick={() => synthesize(groupTargets[0])}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-muted hover:bg-hover hover:text-fg"
                >
                  <Sparkles className="size-3.5" /> Sintetizar
                </button>
              </>
            )}
            {busy.length > 0 ? (
              <button
                type="button"
                aria-label="Parar geração"
                title="Parar (Esc)"
                onClick={() => busy.forEach(stop)}
                className="inline-flex size-8 items-center justify-center rounded-full bg-fg text-app hover:opacity-80"
              >
                <Square className="size-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Enviar"
                disabled={!canSend}
                onClick={send}
                className="inline-flex size-8 items-center justify-center rounded-full bg-fg text-app transition-opacity hover:opacity-80 disabled:opacity-25"
              >
                <ArrowUp className="size-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
