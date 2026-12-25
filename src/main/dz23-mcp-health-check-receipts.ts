import { createHash, randomUUID } from 'node:crypto'
import { constants, closeSync, fsyncSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, parse, resolve } from 'node:path'

export type HealthCheckReceiptResult = {
  status: 'completed' | 'cancelled'
  results: Array<{ target: string; status: 'failed' } | { target: string; status: 'verified'; result: {
    provider: string; model: string; verified_at: string; latency_ms: number; estimated_cost_usd: number | null; expected_reply: boolean
  } }>
}

/** Supply all normalized request IDs and the complete validated plan (including prices and budget). */
export type HealthCheckReceiptBinding = { requestIds: readonly string[]; plan: unknown }
export interface HealthCheckReceiptStore {
  run(binding: HealthCheckReceiptBinding, operation: () => Promise<HealthCheckReceiptResult>, signal?: AbortSignal): Promise<HealthCheckReceiptResult>
}

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const HASH = /^[a-f0-9]{64}$/
const MAX_RECORDS = 4096
const MAX_BYTES = 8 * 1024 * 1024
type Entry = { ids: string[]; hash: string; state: 'pending' } | { ids: string[]; hash: string; state: 'complete'; result: HealthCheckReceiptResult }
type Ledger = { version: 1; entries: Entry[] }

function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value === 'object' && value !== null && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`
  }
  throw new TypeError('Health check binding must contain only JSON values')
}

function idsOf(ids: readonly string[]): string[] {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 7 || ids.some(id => typeof id !== 'string' || !UUID.test(id))) throw new TypeError('Invalid health check request IDs')
  const normalized = ids.map(id => id.toLowerCase())
  if (new Set(normalized).size !== normalized.length) throw new TypeError('Duplicate health check request IDs')
  return normalized
}

function receipt(value: unknown): HealthCheckReceiptResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid health check receipt')
  const r = value as Record<string, unknown>
  if (!['completed','cancelled'].includes(String(r.status)) || !Array.isArray(r.results) || r.results.length > 7) throw new Error('Invalid health check receipt')
  const results: HealthCheckReceiptResult['results'] = r.results.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid health check result')
    const item = raw as Record<string, unknown>
    if (typeof item.target !== 'string' || item.target.length > 256 || !/^[a-z0-9][a-z0-9_-]{0,39}:[^\s\x00-\x1f\x7f]{1,200}$/i.test(item.target)) throw new Error('Invalid health check target')
    if (item.status === 'failed') return { target: item.target, status: 'failed' as const }
    if (item.status !== 'verified' || !item.result || typeof item.result !== 'object' || Array.isArray(item.result)) throw new Error('Invalid health check result')
    const v = item.result as Record<string, unknown>
    if (typeof v.provider !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(v.provider) || typeof v.model !== 'string' || !v.model || v.model.length > 200 || /[\x00-\x1f\x7f]/.test(v.model)
        || typeof v.verified_at !== 'string' || !Number.isFinite(Date.parse(v.verified_at)) || v.verified_at.length > 32
        || typeof v.latency_ms !== 'number' || !Number.isFinite(v.latency_ms) || v.latency_ms < 0
        || (v.estimated_cost_usd !== null && (typeof v.estimated_cost_usd !== 'number' || !Number.isFinite(v.estimated_cost_usd) || v.estimated_cost_usd < 0))
        || typeof v.expected_reply !== 'boolean' || `${v.provider}:${v.model}` !== item.target) throw new Error('Invalid health check verification')
    // Persist only the public receipt fields, never arbitrary provider data.
    return { target: item.target, status: 'verified' as const, result: { provider: v.provider, model: v.model, verified_at: v.verified_at,
      latency_ms: v.latency_ms, estimated_cost_usd: v.estimated_cost_usd as number | null, expected_reply: v.expected_reply } }
  })
  if (new Set(results.map(item => item.target)).size !== results.length) throw new Error('Duplicate health check result')
  return { status: r.status as HealthCheckReceiptResult['status'], results }
}

/** Durable intent is published before operation. Pending/uncertain intents never dispatch again. */
export function createDz23HealthCheckReceiptStore(directory: string, options: { lockTimeoutMs?: number } = {}): HealthCheckReceiptStore {
  if (!isAbsolute(directory) || resolve(directory) === parse(resolve(directory)).root) throw new TypeError('Absolute non-root health receipt directory required')
  const lockTimeoutMs = options.lockTimeoutMs ?? 10_000
  if (!Number.isSafeInteger(lockTimeoutMs) || lockTimeoutMs < 1 || lockTimeoutMs > 30_000) throw new TypeError('Invalid health receipt lock timeout')
  const dir = resolve(directory), file = join(dir, 'health-check-receipts.json'), lock = join(dir, 'health-check-receipts.lock')
  function read(): Ledger {
    let fd: number
    try { fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, entries: [] }; throw error }
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Invalid health check receipt ledger')
      const raw = readFileSync(fd)
      if (raw.length > MAX_BYTES) throw new Error('Health check receipt ledger exceeds capacity')
      const parsed = JSON.parse(raw.toString('utf8')) as Ledger
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.entries) || parsed.entries.length > MAX_RECORDS) throw new Error('Invalid health check receipt ledger')
      const seen = new Set<string>()
      const entries = parsed.entries.map((entry): Entry => {
        if (!entry || !Array.isArray(entry.ids) || typeof entry.hash !== 'string' || !HASH.test(entry.hash)) throw new Error('Invalid health check receipt entry')
        const ids = idsOf(entry.ids)
        if (ids.some(id => seen.has(id))) throw new Error('Duplicate health check receipt entry')
        ids.forEach(id => seen.add(id))
        if (entry.state === 'pending') return { ids, hash: entry.hash, state: 'pending' }
        if (entry.state === 'complete') return { ids, hash: entry.hash, state: 'complete', result: receipt(entry.result) }
        throw new Error('Invalid health check receipt state')
      })
      return { version: 1, entries }
    } finally { closeSync(fd) }
  }
  function write(ledger: Ledger) {
    const data = JSON.stringify(ledger)
    if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('Health check receipt ledger exceeds capacity')
    const temp = `${file}.${randomUUID()}.tmp`
    let created = false
    try {
      const fd = openSync(temp, 'wx', 0o600); created = true
      try { writeFileSync(fd, data); fsyncSync(fd) } finally { closeSync(fd) }
      renameSync(temp, file); created = false
      // Directory fsync is supported on POSIX; Windows does not expose it through Node.
      if (process.platform !== 'win32') {
        const parent = openSync(dir, constants.O_RDONLY)
        try { fsyncSync(parent) } finally { closeSync(parent) }
      }
    } finally { if (created) { try { unlinkSync(temp) } catch { /* orphan cannot authorize dispatch */ } } }
  }
  async function transaction<T>(fn: (ledger: Ledger) => T): Promise<T> {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const stat = lstatSync(dir)
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid health check receipt directory')
    // Brief contention is expected across desktop processes. Never remove a
    // foreign/stale lock; a crash requires operator inspection.
    const deadline = performance.now() + lockTimeoutMs
    for (;;) {
      try { mkdirSync(lock, { mode: 0o700 }); break }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || performance.now() >= deadline) throw error
        await new Promise(resolveDelay => setTimeout(resolveDelay, 20))
      }
    }
    try { const ledger = read(); return fn(ledger) } finally { rmdirSync(lock) }
  }
  return {
    async run(binding, operation, signal) {
      signal?.throwIfAborted()
      const ids = idsOf(binding.requestIds)
      const hash = createHash('sha256').update(canonical({ ids, plan: binding.plan })).digest('hex')
      const prior = await transaction(ledger => {
        const matches = ledger.entries.filter(entry => entry.ids.some(id => ids.includes(id)))
        if (matches.length) {
          const entry = matches[0]
          if (matches.length !== 1 || entry.hash !== hash || canonical(entry.ids) !== canonical(ids)) throw new Error('Health check request ID binding conflict')
          if (entry.state !== 'complete') throw new Error('Health check outcome uncertain; reconciliation required')
          return entry.result
        }
        if (ledger.entries.reduce((count, entry) => count + entry.ids.length, 0) + ids.length > MAX_RECORDS) throw new Error('Health check receipt capacity exhausted')
        ledger.entries.push({ ids, hash, state: 'pending' }); write(ledger)
        return undefined
      })
      if (prior) return prior
      // Any exception, cancellation or write failure leaves the durable intent pending.
      signal?.throwIfAborted()
      const result = receipt(await operation())
      await transaction(ledger => {
        const index = ledger.entries.findIndex(entry => entry.hash === hash && entry.state === 'pending' && canonical(entry.ids) === canonical(ids))
        if (index < 0) throw new Error('Health check receipt intent missing; reconciliation required')
        ledger.entries[index] = { ids, hash, state: 'complete', result }; write(ledger)
      })
      return result
    },
  }
}
