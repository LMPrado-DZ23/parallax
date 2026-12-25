import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { build } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDz23HealthCheckReceiptStore, type HealthCheckReceiptResult } from './dz23-mcp-health-check-receipts'

const roots: string[] = []
async function directory() {
  const root = await mkdtemp(join(tmpdir(), 'dz23-health-receipts-'))
  roots.push(root)
  return root
}
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
const id = '00000000-0000-4000-8000-00000000000a'
const other = '00000000-0000-4000-8000-00000000000b'
const binding = { requestIds: [id], plan: { target: 'openai:test', budget: 0.01, private_note: 'binding-only-private' } }
const result: HealthCheckReceiptResult = { status: 'completed', results: [{ target: 'openai:test', status: 'verified', result: {
  provider: 'openai', model: 'test', verified_at: '2026-12-24T00:00:00.000Z', latency_ms: 10, estimated_cost_usd: 0.001, expected_reply: true,
} }] }

describe('durable health check receipts', () => {
  it('replays the public receipt after reopening without dispatch or renewed consent', async () => {
    const root = await directory()
    const operation = vi.fn(async () => result)
    await expect(createDz23HealthCheckReceiptStore(root).run(binding, operation)).resolves.toEqual(result)
    await expect(createDz23HealthCheckReceiptStore(root).run({ ...binding, requestIds: [id.toUpperCase()] }, operation)).resolves.toEqual(result)
    expect(operation).toHaveBeenCalledOnce()
    const ledger = await readFile(join(root, 'health-check-receipts.json'), 'utf8')
    expect(ledger).not.toContain('binding-only-private')
    expect(ledger).not.toContain('"budget"')
  })

  it('rejects changed or overlapping bindings and case-variant duplicate IDs', async () => {
    const root = await directory(), store = createDz23HealthCheckReceiptStore(root)
    const operation = vi.fn(async () => result)
    await store.run(binding, operation)
    await expect(store.run({ ...binding, plan: { target: 'openai:test', budget: 0.02 } }, operation)).rejects.toThrow(/binding conflict/)
    await expect(store.run({ ...binding, requestIds: [id, other] }, operation)).rejects.toThrow(/binding conflict/)
    await expect(store.run({ ...binding, requestIds: [id, id.toUpperCase()] }, operation)).rejects.toThrow(/Duplicate/)
    expect(operation).toHaveBeenCalledOnce()
  })

  it('fails closed on concurrent instances and uncertain outcomes', async () => {
    const root = await directory(), first = createDz23HealthCheckReceiptStore(root), second = createDz23HealthCheckReceiptStore(root)
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    const operation = vi.fn(async () => { await wait; return result })
    const active = first.run(binding, operation)
    await expect(second.run(binding, operation)).rejects.toThrow(/uncertain/)
    release()
    await expect(active).resolves.toEqual(result)
    expect(operation).toHaveBeenCalledOnce()
    const failed = { requestIds: [other], plan: { target: 'openai:other' } }
    await expect(first.run(failed, async () => { throw new Error('unknown effect') })).rejects.toThrow('unknown effect')
    await expect(createDz23HealthCheckReceiptStore(root).run(failed, operation)).rejects.toThrow(/uncertain/)
    expect(operation).toHaveBeenCalledOnce()
  })

  it('does not dispatch with a corrupt ledger or an existing lock', async () => {
    const root = await directory(), store = createDz23HealthCheckReceiptStore(root)
    const operation = vi.fn(async () => result)
    await writeFile(join(root, 'health-check-receipts.json'), '{corrupt')
    await expect(store.run(binding, operation)).rejects.toThrow()
    await writeFile(join(root, 'health-check-receipts.json'), '{"version":1,"entries":[]}')
    await mkdir(join(root, 'health-check-receipts.lock'))
    await expect(createDz23HealthCheckReceiptStore(root, { lockTimeoutMs: 100 }).run(binding, operation)).rejects.toThrow()
    expect(operation).not.toHaveBeenCalled()
  })

  it('retains pending intent if the receipt cannot be persisted', async () => {
    const root = await directory(), store = createDz23HealthCheckReceiptStore(root)
    const operation = vi.fn(async () => {
      await mkdir(join(root, 'health-check-receipts.lock'))
      return result
    })
    await expect(store.run(binding, operation)).rejects.toThrow()
    await rm(join(root, 'health-check-receipts.lock'), { recursive: true })
    await expect(createDz23HealthCheckReceiptStore(root).run(binding, operation)).rejects.toThrow(/uncertain/)
    expect(operation).toHaveBeenCalledOnce()
  })

  it('rejects invalid receipts and never persists extra provider fields', async () => {
    const root = await directory(), store = createDz23HealthCheckReceiptStore(root)
    const withExtra = { ...result, secret: 'must-not-persist' }
    await expect(store.run(binding, async () => withExtra)).resolves.toEqual(result)
    expect(await readFile(join(root, 'health-check-receipts.json'), 'utf8')).not.toContain('must-not-persist')
    await expect(store.run({ requestIds: [other], plan: {} }, async () => ({ status: 'completed', results: [{ target: 'bad', status: 'failed' }] }))).rejects.toThrow(/Invalid/)
    await expect(store.run({ requestIds: [other], plan: {} }, async () => result)).rejects.toThrow(/uncertain/)
  })

  it('admits at most one dispatch across independent processes', async () => {
    const root = await directory(), bundle = join(root, 'store.cjs'), ledger = join(root, 'ledger'), marker = join(root, 'dispatches')
    await build({ entryPoints: [join(process.cwd(), 'src/main/dz23-mcp-health-check-receipts.ts')], outfile: bundle,
      bundle: true, platform: 'node', format: 'cjs' })
    const worker = `const {createDz23HealthCheckReceiptStore}=require(process.argv[1]);
      const fs=require('node:fs'); const store=createDz23HealthCheckReceiptStore(process.argv[2]);
      store.run({requestIds:[process.argv[4]],plan:{budget:0.01}},async()=>{
        fs.appendFileSync(process.argv[3],'dispatch\\n'); await new Promise(r=>setTimeout(r,150));
        return {status:'cancelled',results:[]};
      }).then(()=>console.log('receipt')).catch(error=>{
        if (/outcome uncertain; reconciliation required/.test(error.message)) console.log('blocked');
        else { console.error(error.stack); process.exitCode=1; }
      });`
    const run = promisify(execFile)
    const outcomes = await Promise.allSettled(Array.from({ length: 4 }, () => run(process.execPath, ['-e', worker, bundle, ledger, marker, id])))
    const results = outcomes.map(outcome => {
      if (outcome.status === 'rejected') throw outcome.reason
      return outcome.value
    })
    expect(results.every(r => ['receipt', 'blocked'].includes(r.stdout.trim()))).toBe(true)
    expect(results.some(r => r.stdout.trim() === 'receipt')).toBe(true)
    expect(await readFile(marker, 'utf8')).toBe('dispatch\n')
    await expect(createDz23HealthCheckReceiptStore(ledger).run({ requestIds: [id], plan: { budget: 0.01 } }, async () => {
      throw new Error('must not dispatch again')
    })).resolves.toEqual({ status: 'cancelled', results: [] })
  }, 30000)
})
