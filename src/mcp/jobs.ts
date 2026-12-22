// Runs ask_models and group_discussion in the background. A tool call waits
// for its job up to a time limit and hands back what has finished; get_results
// collects the rest. Hosts such as Codex stop a tool call after 60 seconds, and
// strong models often think for longer than that.
import { randomUUID } from 'node:crypto'
import { groupTurns, stripSpeakerPrefix, systemPromptFor, type PromptSettings } from '../renderer/src/lib/prompt'
import { isAbortError } from '../renderer/src/lib/http'
import type { ChatTurn } from '../renderer/src/lib/providers/types'
import type { Message, Participant, Session } from '../renderer/src/lib/types'
import { adapterFor, type ResolvedModel } from './providers'

export type ReplyStatus = 'running' | 'done' | 'refused' | 'error' | 'stopped'

export interface Reply {
  ref: string
  /** Model label, or the participant's name in a discussion. */
  name: string
  status: ReplyStatus
  text: string
  error?: string
  notice?: string
  ms?: number
  outputTokens?: number
  /** Already returned to the caller. */
  delivered: boolean
}

export interface Turn extends Reply {
  round: number
}

abstract class Job {
  readonly id = randomUUID()
  readonly createdAt = Date.now()
  readonly controller = new AbortController()
  finishedAt?: number
  private listeners = new Set<() => void>()

  get finished(): boolean {
    return this.finishedAt !== undefined
  }

  abstract get progress(): { done: number; total: number; message?: string }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  protected changed() {
    for (const listener of Array.from(this.listeners)) {
      listener()
    }
  }

  protected finish() {
    this.finishedAt = Date.now()
    this.changed()
  }

  stop() {
    this.controller.abort()
  }

  /** Resolves when the job finishes, `ms` pass, or `signal` aborts, whichever comes first. */
  wait(ms: number, signal?: AbortSignal): Promise<void> {
    if (this.finished || signal?.aborted) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        unsubscribe()
        signal?.removeEventListener('abort', done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      const unsubscribe = this.onChange(() => {
        if (this.finished) done()
      })
      signal?.addEventListener('abort', done, { once: true })
    })
  }
}

interface Streamed {
  text: string
  ms: number
  outputTokens?: number
  notice?: string
  refusal?: string
}

/** One request through the shared provider adapters; `onText` sees the reply as it streams. */
async function streamReply(
  target: ResolvedModel,
  request: { system?: string; messages: ChatTurn[]; maxOutputTokens: number; temperature: number | null; thinking?: boolean },
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<Streamed> {
  const started = Date.now()
  let text = ''
  const provider = request.thinking === false ? { ...target.provider.config, thinking: false } : target.provider.config
  const result = await adapterFor(provider.kind).stream(
    {
      provider,
      model: target.model,
      system: request.system,
      messages: request.messages,
      temperature: request.temperature,
      maxOutputTokens: request.maxOutputTokens,
      signal,
    },
    {
      onText(delta) {
        text += delta
        onText(text)
      },
      onReasoning() {
        // Reasoning summaries stay out of the results to keep them short.
      },
    },
  )
  const refusal = result.refusal
    ? `Declined to answer${result.refusal.category ? ` (${result.refusal.category})` : ''}${result.refusal.explanation ? `: ${result.refusal.explanation}` : ''}.`
    : undefined
  return { text, ms: Date.now() - started, outputTokens: result.outputTokens, notice: result.notice, refusal }
}

function failure(err: unknown, signal: AbortSignal): { status: ReplyStatus; error?: string } {
  if (signal.aborted || isAbortError(err)) return { status: 'stopped' }
  return { status: 'error', error: err instanceof Error ? err.message : String(err) }
}

export interface AskInput {
  prompt: string
  system?: string
  /** The app's master instruction, layered before the request's system prompt. */
  master?: string
  models: ResolvedModel[]
  /** Requested models that couldn't be used, reported next to the answers. */
  problems?: Array<{ ref: string; error: string }>
  maxOutputTokens: number
  temperature: number | null
}

export class AskJob extends Job {
  readonly kind = 'ask'
  readonly replies: Reply[]

  constructor(input: AskInput) {
    super()
    this.replies = [
      ...input.models.map((m): Reply => ({ ref: m.ref, name: m.label, status: 'running', text: '', delivered: false })),
      ...(input.problems ?? []).map((p): Reply => ({ ref: p.ref, name: p.ref, status: 'error', error: p.error, text: '', delivered: false })),
    ]
    const signal = this.controller.signal
    const runs = input.models.map(async (target, index) => {
      const reply = this.replies[index]
      try {
        const out = await streamReply(
          target,
          {
            system: layerSystem(input.master, input.system),
            messages: [{ role: 'user', content: input.prompt }],
            maxOutputTokens: input.maxOutputTokens,
            temperature: input.temperature,
          },
          signal,
          (text) => {
            reply.text = text
          },
        )
        Object.assign(reply, { text: out.text, ms: out.ms, outputTokens: out.outputTokens, notice: out.notice })
        reply.status = out.refusal ? 'refused' : 'done'
        if (out.refusal) reply.error = out.refusal
      } catch (err) {
        Object.assign(reply, failure(err, signal))
      }
      this.changed()
    })
    void Promise.allSettled(runs).finally(() => this.finish())
  }

  get progress() {
    const done = this.replies.filter((r) => r.status !== 'running')
    const last = done[done.length - 1]
    return { done: done.length, total: this.replies.length, message: last ? `${last.name} finished` : undefined }
  }
}

export interface GroupMember {
  target: ResolvedModel
  name: string
  persona?: string
}

export interface GroupInput {
  topic: string
  system?: string
  /** The app's master instruction, passed by the caller (same layer order as the app). */
  master?: string
  members: GroupMember[]
  rounds: number
  order: 'sequential' | 'random'
  maxOutputTokens: number
}

export const groupSettings = (master?: string): PromptSettings => ({
  defaultSystemPrompt: (master ?? '').trim(),
  group: { announceRoster: true },
})

/** Layers the master instruction before the caller's system prompt. */
export const layerSystem = (master?: string, system?: string): string | undefined =>
  [master?.trim(), system?.trim()].filter(Boolean).join('\n\n') || undefined

function shuffled<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export class GroupJob extends Job {
  readonly kind = 'group'
  readonly turns: Turn[] = []
  readonly members: GroupMember[]
  readonly rounds: number
  /** Set when the discussion ended early. */
  endNote?: string

  constructor(input: GroupInput) {
    super()
    this.members = input.members
    this.rounds = input.rounds
    void this.run(input)
      .catch((err: unknown) => {
        this.endNote = `The discussion stopped because of an error: ${err instanceof Error ? err.message : String(err)}`
      })
      .finally(() => this.finish())
  }

  get totalTurns(): number {
    return this.members.length * this.rounds
  }

  get progress() {
    const done = this.turns.filter((t) => t.status !== 'running')
    const last = done[done.length - 1]
    return { done: done.length, total: this.totalTurns, message: last ? `${last.name} spoke (round ${last.round})` : undefined }
  }

  private async run(input: GroupInput) {
    const signal = this.controller.signal
    const now = Date.now()
    const participants: Participant[] = input.members.map((m, index) => ({
      id: `p${index}`,
      providerId: m.target.provider.id,
      modelId: m.target.model.id,
      name: m.name,
      color: '',
      systemPrompt: m.persona,
    }))
    const session: Session = {
      id: this.id,
      title: 'Parallax discussion',
      kind: 'group',
      participants,
      messages: [{ id: 'topic', role: 'user', content: input.topic, createdAt: now }],
      systemPrompt: input.system,
      createdAt: now,
      updatedAt: now,
    }

    for (let round = 1; round <= input.rounds; round++) {
      const order = input.order === 'random' ? shuffled(participants) : participants
      let spoke = 0
      for (const participant of order) {
        if (signal.aborted) {
          this.endNote = 'Stopped before the end.'
          return
        }
        const member = input.members[participants.indexOf(participant)]
        const turn: Turn = { round, ref: member.target.ref, name: member.name, status: 'running', text: '', delivered: false }
        this.turns.push(turn)
        try {
          const out = await streamReply(
            member.target,
            {
      system: systemPromptFor(session, participant, groupSettings(input.master)),
              messages: groupTurns(session, participant, session.messages),
              maxOutputTokens: input.maxOutputTokens,
              temperature: null,
              // Quick, conversational turns.
              thinking: false,
            },
            signal,
            (text) => {
              turn.text = text
            },
          )
          const text = stripSpeakerPrefix(out.text, member.name).trim()
          Object.assign(turn, { text, ms: out.ms, outputTokens: out.outputTokens, notice: out.notice })
          if (out.refusal) {
            Object.assign(turn, { status: 'refused', error: out.refusal })
          } else {
            turn.status = 'done'
            if (text) spoke++
            const message: Message = {
              id: `t${this.turns.length}`,
              role: 'assistant',
              content: text,
              createdAt: Date.now(),
              participantId: participant.id,
              status: 'done',
            }
            session.messages.push(message)
          }
        } catch (err) {
          Object.assign(turn, failure(err, signal))
        }
        this.changed()
      }
      if (signal.aborted) {
        this.endNote = 'Stopped before the end.'
        return
      }
      if (spoke === 0) {
        this.endNote = `Ended after round ${round}: no participant could answer.`
        return
      }
    }
  }
}

export type AnyJob = AskJob | GroupJob

const KEEP_FINISHED_MS = 30 * 60_000
const MAX_JOBS = 50

export interface JobReservation {
  add<T extends AnyJob>(job: T): T
  release(): void
}

export class JobStore {
  private jobs = new Map<string, AnyJob>()
  private reservations = 0

  hasCapacity(): boolean {
    this.prune()
    return this.jobs.size + this.reservations < MAX_JOBS
  }

  reserve(): JobReservation | undefined {
    this.prune()
    if (this.jobs.size + this.reservations >= MAX_JOBS) return undefined
    this.reservations++
    let reserved = true
    const release = () => {
      if (!reserved) return
      reserved = false
      this.reservations--
    }
    return {
      add: <T extends AnyJob>(job: T) => {
        if (!reserved) throw new Error('The Parallax MCP job reservation is no longer active.')
        release()
        this.jobs.set(job.id, job)
        return job
      },
      release,
    }
  }

  add<T extends AnyJob>(job: T): T {
    this.prune()
    if (this.jobs.size + this.reservations >= MAX_JOBS) throw new Error('The Parallax MCP job limit has been reached; wait for or stop an active job.')
    this.jobs.set(job.id, job)
    return job
  }

  get(id: string): AnyJob | undefined {
    return this.jobs.get(id.trim())
  }

  latest(): AnyJob | undefined {
    return [...this.jobs.values()].pop()
  }

  private prune() {
    const now = Date.now()
    for (const [id, job] of this.jobs) {
      if (job.finishedAt && now - job.finishedAt > KEEP_FINISHED_MS) this.jobs.delete(id)
    }
    while (this.jobs.size >= MAX_JOBS) {
      const finished = [...this.jobs].find(([, job]) => job.finished)
      if (!finished) break
      this.jobs.delete(finished[0])
    }
  }

  stopAll() {
    for (const job of this.jobs.values()) job.stop()
  }

  /** Abort running jobs and wait up to `ms` for their work to settle. */
  async stopAllAndWait(ms: number): Promise<boolean> {
    const active = [...this.jobs.values()].filter((job) => !job.finished)
    for (const job of active) job.stop()
    const deadline = Date.now() + Math.max(0, ms)
    await Promise.all(active.map((job) => job.wait(Math.max(0, deadline - Date.now()))))
    return active.every((job) => job.finished)
  }
}
