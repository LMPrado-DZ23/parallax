import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { fork, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const project = 'parallax-0123456789abcdef0123456789abcdef'
let fixture: string
let worker: string
const children = new Set<ChildProcess>()

beforeAll(async () => {
  fixture = await mkdtemp(join(tmpdir(), 'dz23-intent-process-'))
  worker = join(fixture, 'worker.cjs')
  const result = await build({
    stdin: {
      contents: `
        import { Dz23MissionIntentStore } from './src/main/dz23-mission-intent-store'
        const store = new Dz23MissionIntentStore(process.argv[2], process.argv[3])
        process.on('message', async message => {
          if (message !== 'go') return
          try {
            const value = await store.prepare(process.argv[4], process.argv[5])
            process.send({ok:true, value}, () => process.disconnect())
          } catch (error) {
            process.send({ok:false, error:String(error.message)}, () => process.disconnect())
          }
        })
        process.send({ready:true})
      `,
      resolveDir: process.cwd(), loader: 'ts'
    },
    bundle: true, platform: 'node', format: 'cjs', write: false
  })
  await writeFile(worker, result.outputFiles[0].contents)
}, 30000)

async function stopChildren() {
  await Promise.all([...children].map(child => new Promise<void>(resolveExit => {
    child.once('close', () => resolveExit())
    child.kill()
  })))
}

afterEach(stopChildren)
afterAll(async () => {
  await stopChildren()
  if (fixture) await rm(fixture, {recursive:true, force:true})
})

type Result = {ok: boolean; value?: {mission_id: string; phase: string}; error?: string}
function start(root: string, mission: string, hash: string) {
  const child = fork(worker, [root, project, mission, hash], {stdio:['ignore','ignore','pipe','ipc']})
  children.add(child)
  let stderr = ''
  child.stderr?.on('data', chunk => { stderr += String(chunk) })
  let readyResolve!: () => void
  let readyReject!: (error: Error) => void
  let resultResolve!: (result: Result) => void
  let resultReject!: (error: Error) => void
  const ready = new Promise<void>((res, rej) => { readyResolve = res; readyReject = rej })
  const result = new Promise<Result>((res, rej) => { resultResolve = res; resultReject = rej })
  // Attach a handler immediately so early process failures cannot become unhandled rejections.
  void result.catch(() => undefined)
  // Startup includes Node initialization for every competing process. Give it
  // its own budget, including time at the ready barrier. Per-test cleanup
  // terminates workers that never receive go; exit clears the watchdog.
  let timer = setTimeout(() => child.kill(), 60000)
  let received = false
  child.on('message', message => {
    const data = message as {ready?: boolean} & Result
    if (data.ready) readyResolve()
    else { received = true; resultResolve(data) }
  })
  const fail = (error: Error) => { readyReject(error); resultReject(error) }
  child.on('error', fail)
  child.on('close', (code, signal) => {
    clearTimeout(timer)
    children.delete(child)
    if (!received) fail(new Error(`worker exited ${code}/${signal}: ${stderr}`))
  })
  return {ready, result, go: () => {
    clearTimeout(timer)
    timer = setTimeout(() => child.kill(), 30000)
    child.send('go')
  }}
}

describe('mission intent directory lock across processes', () => {
  it('waits for an externally held directory lock', async () => {
    const root = await mkdtemp(join(fixture, 'held-'))
    const lock = join(root, 'parallax-mission-intents.json.lock')
    await mkdir(lock)
    const child = start(root, 'mission-held', 'a'.repeat(64))
    await child.ready
    child.go()
    try {
      await new Promise(resolveDelay => setTimeout(resolveDelay, 150))
      expect(await readdir(root)).toEqual(['parallax-mission-intents.json.lock'])
    } finally { await rmdir(lock) }
    expect(await child.result).toMatchObject({ok:true, value:{phase:'pending'}})
    expect(await readdir(root)).toEqual(['parallax-mission-intents.json'])
  }, 90000)

  it('preserves all distinct prepares and admits only one competing start', async () => {
    const root = await mkdtemp(join(fixture, 'race-'))
    const distinct = Array.from({length: 6}, (_, i) => start(root, `mission-${i}`, String(i).repeat(64)))
    await Promise.all(distinct.map(child => child.ready))
    distinct.forEach(child => child.go())
    const results = await Promise.all(distinct.map(child => child.result))
    expect(results.every(result => result.ok)).toBe(true)
    const competing = ['a', 'b', 'c', 'd'].map(hash => start(root, 'mission-shared', hash.repeat(64)))
    await Promise.all(competing.map(child => child.ready))
    competing.forEach(child => child.go())
    const conflicts = await Promise.all(competing.map(child => child.result))
    expect(conflicts.filter(result => result.ok)).toHaveLength(1)
    expect(conflicts.filter(result => !result.ok).every(result => /unresolved|reconcile/.test(result.error ?? ''))).toBe(true)
    const ledger = JSON.parse(await readFile(resolve(root, 'parallax-mission-intents.json'), 'utf8'))
    expect(ledger.operations).toHaveLength(7)
    expect(ledger.operations.map((item: {mission_id: string}) => item.mission_id).sort())
      .toEqual(['mission-0','mission-1','mission-2','mission-3','mission-4','mission-5','mission-shared'])
  }, 120000)
})
