import { describe, expect, it } from 'vitest'
import { AskJob, groupSettings, JobStore, layerSystem, type AnyJob } from './jobs'
import { systemPromptFor } from '../renderer/src/lib/prompt'
import type { Participant, Session } from '../renderer/src/lib/types'

const participant: Participant = {
  id: 'p0',
  providerId: 'demo',
  modelId: 'demo-concise',
  name: 'Modelo A',
  color: '#888',
  systemPrompt: 'PERSONA'
}

function session(): Session {
  return {
    id: 's1',
    title: 'MCP',
    kind: 'group',
    participants: [participant],
    messages: [],
    systemPrompt: 'CONVERSA',
    createdAt: 1,
    updatedAt: 1
  }
}

describe('MCP master instruction', () => {
  it('layerSystem põe a mestre antes da instrução do pedido', () => {
    expect(layerSystem('MESTRE', 'PEDIDO')).toBe('MESTRE\n\nPEDIDO')
    expect(layerSystem('', 'PEDIDO')).toBe('PEDIDO')
    expect(layerSystem(undefined, undefined)).toBeUndefined()
  })

  it('o grupo do MCP soma mestre, conversa e persona na mesma ordem do app', () => {
    const settings = groupSettings('MESTRE')
    const prompt = systemPromptFor(session(), participant, settings)!
    const master = prompt.indexOf('MESTRE')
    const conversation = prompt.indexOf('CONVERSA')
    const persona = prompt.indexOf('PERSONA')
    expect(master).toBeGreaterThanOrEqual(0)
    expect(conversation).toBeGreaterThan(master)
    expect(persona).toBeGreaterThan(conversation)
  })

  it('sem mestre, o caminho MCP não injeta texto vazio', () => {
    const prompt = systemPromptFor(session(), participant, groupSettings())!
    expect(prompt).not.toContain('MESTRE')
    expect(prompt).toContain('CONVERSA')
  })
})

describe('MCP job capacity', () => {
  it('assigns each job an opaque UUID identifier', () => {
    const first = new AskJob({
      prompt: 'test', models: [], maxOutputTokens: 16, temperature: null
    })
    const second = new AskJob({
      prompt: 'test', models: [], maxOutputTokens: 16, temperature: null
    })

    expect(first.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(second.id).not.toBe(first.id)
  })

  it('does not stop or evict active jobs when the store is full', () => {
    const jobs = new JobStore()
    const stopped = new Set<string>()
    const makeJob = (id: string) => ({id, stop: () => stopped.add(id)}) as unknown as AnyJob
    const active = Array.from({length: 50}, (_, index) => makeJob(`active-${index}`))
    active.forEach(job => jobs.add(job))

    expect(jobs.hasCapacity()).toBe(false)
    expect(() => jobs.add(makeJob('overflow'))).toThrow('job limit has been reached')
    expect(active.every(job => jobs.get(job.id) === job)).toBe(true)
    expect(stopped.size).toBe(0)
  })

  it('evicts a finished entry to admit new work while retaining every active job', () => {
    const jobs = new JobStore()
    const makeJob = (id: string, finishedAt?: number) => ({id, finishedAt, finished: finishedAt !== undefined, stop: () => undefined}) as unknown as AnyJob
    const active = Array.from({length: 49}, (_, index) => makeJob(`active-${index}`))
    active.forEach(job => jobs.add(job))
    const finished = makeJob('finished', Date.now())
    jobs.add(finished)

    expect(jobs.hasCapacity()).toBe(true)
    expect(jobs.get('finished')).toBeUndefined()
    expect(active.every(job => jobs.get(job.id) === job)).toBe(true)
    jobs.add(makeJob('new'))
    expect(jobs.get('new')).toBeDefined()
  })

  it('reserves capacity synchronously while a request resolves models', () => {
    const jobs = new JobStore()
    const makeJob = (id: string) => ({id, stop: () => undefined}) as unknown as AnyJob
    Array.from({length: 49}, (_, index) => makeJob(`active-${index}`)).forEach(job => jobs.add(job))

    const first = jobs.reserve()
    expect(first).toBeDefined()
    expect(jobs.hasCapacity()).toBe(false)
    expect(jobs.reserve()).toBeUndefined()
    expect(() => jobs.add(makeJob('unreserved'))).toThrow('job limit has been reached')
    first!.release()
    const second = jobs.reserve()
    expect(second).toBeDefined()
    second?.release()
  })

  it('waits for stopped jobs to settle before completing shutdown', async () => {
    const jobs = new JobStore()
    let stopped = false
    const job = {
      id: 'shutdown-test',
      finished: false,
      stop() { stopped = true },
      async wait(this: { finished: boolean }) { this.finished = true }
    } as unknown as AnyJob
    jobs.add(job)

    await expect(jobs.stopAllAndWait(100)).resolves.toBe(true)
    expect(stopped).toBe(true)
    expect((job as { finished: boolean }).finished).toBe(true)
  })

  it('reports when a stopped job does not settle before the wait limit', async () => {
    const jobs = new JobStore()
    let stopped = false
    const job = {
      id: 'shutdown-timeout-test',
      finished: false,
      stop() { stopped = true },
      async wait(ms: number) { await new Promise((resolve) => setTimeout(resolve, ms)) }
    } as unknown as AnyJob
    jobs.add(job)

    await expect(jobs.stopAllAndWait(1)).resolves.toBe(false)
    expect(stopped).toBe(true)
  })
})
