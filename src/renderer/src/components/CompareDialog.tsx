import { useMemo, useState } from 'react'
import { diffWords } from 'diff'
import { ExternalLink, Star } from 'lucide-react'
import { metricParts } from '../lib/format'
import { metricWinner } from '../lib/compare-metrics'
import { groupComparison } from '../lib/group-comparison'
import { authorName } from '../lib/prompt'
import type { Message, Participant, Session } from '../lib/types'
import { useStore } from '../store'
import { CopyButton, Markdown } from './Markdown'
import { Avatar, Dialog, IconButton, Segmented, cn } from './ui'

interface Entry {
  session: Session
  message: Message
  participant?: Participant
}

function collect(sessions: Record<string, Session>, panes: string[], broadcastId: string) {
  let prompt = ''
  const entries: Entry[] = []
  const ordered = Object.values(sessions).sort((a, b) => {
    const ia = panes.indexOf(a.id)
    const ib = panes.indexOf(b.id)
    if (ia !== -1 || ib !== -1) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib)
    return a.createdAt - b.createdAt
  })
  for (const session of ordered) {
    const promptMessage = session.messages.find((m) => m.broadcastId === broadcastId && m.role === 'user')
    if (!promptMessage) continue
    prompt = promptMessage.content
    const participants = new Map(session.participants.map((p) => [p.id, p]))
    for (const message of session.messages) {
      if (message.broadcastId === broadcastId && message.role === 'assistant') {
        entries.push({ session, message, participant: message.participantId ? participants.get(message.participantId) : undefined })
      }
    }
  }
  return { prompt, entries }
}

function similarity(a: string, b: string): number {
  if (!a && !b) return 1
  let common = 0
  for (const part of diffWords(a, b)) if (!part.added && !part.removed) common += part.value.length
  return (2 * common) / (a.length + b.length)
}

function DiffText({ base, other }: { base: string; other: string }) {
  const parts = useMemo(() => diffWords(base, other), [base, other])
  return (
    <div className="whitespace-pre-wrap text-[14px] leading-relaxed [overflow-wrap:anywhere]">
      {parts.map((part, i) => (
        <span key={i} className={part.added ? 'diff-added' : part.removed ? 'diff-removed' : undefined}>
          {part.value}
        </span>
      ))}
    </div>
  )
}

type View = 'rendered' | 'diff'

export function CompareDialog() {
  const broadcastId = useStore((s) => s.compareBroadcastId)
  const groupTurn = useStore((s) => s.compareGroupTurn)
  const sessions = useStore((s) => s.sessions)
  const panes = useStore((s) => s.panes)
  const close = useStore((s) => s.closeCompare)
  const openSession = useStore((s) => s.openSession)
  const patchMessage = useStore((s) => s.patchMessage)
  const [view, setView] = useState<View>('rendered')
  const [baseline, setBaseline] = useState(0)

  const { prompt, entries } = useMemo(
    () => groupTurn
      ? groupComparison(sessions[groupTurn.sessionId], groupTurn.messageId)
      : broadcastId ? collect(sessions, panes, broadcastId) : { prompt: '', entries: [] },
    [broadcastId, groupTurn, sessions, panes],
  )

  const finished = entries.filter((e) => e.message.status === 'done' && e.message.metrics)
  const pick = (score: (e: Entry) => number | undefined, best: 'min' | 'max') =>
    metricWinner(finished.map((entry) => ({ id: entry.message.id, value: score(entry) })), best)
  const badges: Record<string, string[]> = {}
  const award = (id: string | undefined, label: string) => {
    if (id) (badges[id] ??= []).push(label)
  }
  award(pick((e) => e.message.metrics?.firstTokenMs, 'min'), 'Início mais rápido')
  award(pick((e) => e.message.metrics?.totalMs, 'min'), 'Terminou primeiro')
  award(pick((e) => e.message.metrics?.outputTokens, 'max'), 'Mais tokens')
  award(pick((e) => e.message.metrics?.outputTokens, 'min'), 'Menos tokens')

  const baseIndex = Math.min(baseline, Math.max(0, entries.length - 1))
  const base = entries[baseIndex]

  return (
    <Dialog open={!!broadcastId || !!groupTurn} onClose={close} title="Comparar respostas" className="h-[88vh] max-w-[min(96vw,1680px)]">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Pergunta</div>
          <div className="line-clamp-2 text-sm">{prompt}</div>
        </div>
        <Segmented<View>
          value={view}
          onChange={setView}
          options={[
            { value: 'rendered', label: 'Formatado' },
            { value: 'diff', label: 'Diferenças' },
          ]}
        />
        {view === 'diff' && entries.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-muted">
            Comparado com
            <select
              value={baseIndex}
              onChange={(e) => setBaseline(Number(e.target.value))}
              className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-fg"
            >
              {entries.map((entry, i) => (
                <option key={entry.message.id} value={i}>
                  {entry.participant || entry.message.model ? authorName(entry.message, entry.participant) : `Resposta ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted">Nenhuma resposta para comparar ainda.</div>
      ) : (
        <div className="grid min-h-0 flex-1 auto-cols-[minmax(320px,1fr)] grid-flow-col overflow-x-auto">
          {entries.map((entry, index) => {
            const { message, session, participant } = entry
  const name = participant || message.model ? authorName(message, participant) : 'Assistente'
            const isBase = view === 'diff' && base?.message.id === message.id
            const overlap =
              view === 'diff' && !isBase && base && message.content && base.message.content
                ? similarity(base.message.content, message.content)
                : undefined
            return (
              <section key={message.id} className="flex min-h-0 flex-col border-r border-line last:border-r-0">
                <header className="space-y-1.5 border-b border-line px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Avatar color={participant?.color ?? '#8f8f8f'} name={name} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{name}</div>
                      <div className="truncate text-xs text-subtle">
                        {session.kind === 'group' ? `${session.title} (grupo)` : (message.model?.modelId ?? '')}
                      </div>
                    </div>
                    <IconButton
        label={message.starred ? 'Remover destaque' : 'Destacar esta resposta'}
                      onClick={() => patchMessage(session.id, message.id, { starred: !message.starred })}
                    >
                      <Star className={cn('size-4', message.starred && 'fill-current text-warn')} />
                    </IconButton>
                    <CopyButton text={message.content} />
                    <IconButton
                      label="Abrir esta conversa"
                      onClick={() => {
                        openSession(session.id, 'replace')
                        close()
                      }}
                    >
                      <ExternalLink className="size-4" />
                    </IconButton>
                  </div>
                  <div className="flex min-h-5 flex-wrap items-center gap-1">
                    {(badges[message.id] ?? []).map((label) => (
                      <span key={label} className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                        {label}
                      </span>
                    ))}
                    {isBase && <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">Referência</span>}
                    {overlap != null && (
                      <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">
                        {Math.round(overlap * 100)}% de palavras em comum
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-subtle">
                    {message.status === 'streaming'
                      ? 'Gerando…'
                      : message.status === 'error'
                        ? 'Falhou'
                        : message.status === 'stopped'
                          ? 'Interrompida'
                          : message.status === 'refused'
                            ? 'Resposta recusada'
                            : metricParts(message.metrics).join(' · ')}
                  </div>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                  {message.status === 'refused' ? (
                    <p className="text-sm text-muted">{message.notice ?? 'O modelo recusou a resposta.'}</p>
                  ) : message.status === 'error' ? (
                    <p className="text-sm text-danger">{message.error}</p>
                  ) : view === 'diff' && base && !isBase ? (
                    <DiffText base={base.message.content} other={message.content} />
                  ) : view === 'diff' ? (
                    <div className="whitespace-pre-wrap text-[14px] leading-relaxed">{message.content}</div>
                  ) : (
                    <Markdown text={message.content || (message.status === 'streaming' ? '…' : '')} />
                  )}
                  {index === 0 && entries.length === 1 && (
                    <p className="mt-4 text-xs text-subtle">Só uma resposta até agora. Envie para mais conversas para comparar.</p>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </Dialog>
  )
}
