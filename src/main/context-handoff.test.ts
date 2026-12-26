import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtemp, mkdir, readFile, writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {describe, expect, it} from 'vitest'
import {
  buildPortableContextHandoff, buildPortableContextHandoffFromWorkspace, CONTEXT_HANDOFF_MAX_BYTES, CONTEXT_HANDOFF_MAX_DIFF_BYTES,
  CONTEXT_HANDOFF_SCHEMA, CONTEXT_ONLY_HANDOFF_SCHEMA, HANDOFF_CONTEXT_ONLY, inspectPortableContextHandoff, selectedWorkspaceFiles, serializePortableContextHandoff,
  portableContextHandoffExportReceipt, setPortableHandoffDestination, validatePortableContextHandoff,
} from './context-handoff'

const SHA = 'a'.repeat(40)
// Real Git processes can be slow on Windows, especially under the full suite.
const GIT_INTEGRATION_TIMEOUT_MS = 120_000
function fixtureGit(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, '-c', 'user.name=Parallax Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {windowsHide:true, timeout:GIT_INTEGRATION_TIMEOUT_MS})
}
function initFixtureGit(root: string) {
  fixtureGit(root, 'init', '-q', '--template=')
}
const sample = () => buildPortableContextHandoff({
  objective: 'Revisar integração', baseSha: SHA, allowedFiles: ['src/main/index.ts'],
  decisions: ['Manter OAuth separado'], pending: ['Executar E2E'], references: ['issue 12'],
  tests: ['npm test -- --run'], diff: 'diff --git a/src/main/index.ts b/src/main/index.ts\n+ok\n',
}, new Date('2026-12-20T00:00:00Z'))

describe('portable AI Bridge context handoff', () => {
  it('validates the shared Python/TypeScript V1 canonical hash fixture', async () => {
    const bytes = await readFile('scripts/fixtures/portable-handoff-v1.json')
    const payload = validatePortableContextHandoff(JSON.parse(bytes.toString('utf8')))
    expect(payload).toEqual(sample())
    expect(inspectPortableContextHandoff(bytes).sha256).toBe(payload.sha256)
  })

  it('validates the shared Python/TypeScript context-only V2 fixture', async () => {
    const bytes = await readFile('scripts/fixtures/portable-handoff-v2.json')
    const payload = validatePortableContextHandoff(JSON.parse(bytes.toString('utf8')))
    expect(payload.schema).toBe(CONTEXT_ONLY_HANDOFF_SCHEMA)
    expect(payload.handoff_mode).toBe(HANDOFF_CONTEXT_ONLY)
    expect(inspectPortableContextHandoff(bytes).sha256).toBe(payload.sha256)
  })

  it('does not construct packages with protected file names', () => {
    expect(() => buildPortableContextHandoff({objective:'Review',baseSha:SHA,allowedFiles:['config/.env']})).toThrow(/file paths/)
  })

  it('rejects protected file names even in a correctly hashed incoming package', () => {
    const payload = {...sample(), allowed_files:['config/.env']}
    const {sha256:_hash, ...body} = payload
    const sha256 = createHash('sha256').update(JSON.stringify(body,Object.keys(body).sort()),'utf8').digest('hex')
    expect(() => validatePortableContextHandoff({...body,sha256})).toThrow(/file paths/)
  })

  it('inspects bounded local JSON without returning or applying its diff', () => {
    const payload = sample()
    const inspected = inspectPortableContextHandoff(Buffer.from(serializePortableContextHandoff(payload)))
    expect(inspected).toEqual({schema:payload.schema, sha256:payload.sha256, files:1, diff_truncated:false, destination:''})
    expect(inspected).not.toHaveProperty('diff')
    expect(() => inspectPortableContextHandoff(Buffer.from('{broken'))).toThrow(/UTF-8 JSON/)
    expect(() => inspectPortableContextHandoff(Buffer.alloc(CONTEXT_HANDOFF_MAX_BYTES + 1))).toThrow(/256 KiB/)
    expect(() => inspectPortableContextHandoff(Buffer.from(JSON.stringify({...payload, objective:'tampered'})))).toThrow(/hash/)
  })

  it('creates the source-compatible versioned shape and round-trips canonical JSON/hash', () => {
    const payload = sample()
    expect(payload.schema).toBe('ai_bridge.handoff/v1')
    expect(payload.base_sha).toBe(SHA)
    expect(payload.destination).toBe('')
    expect(validatePortableContextHandoff(JSON.parse(serializePortableContextHandoff(payload)))).toEqual(payload)
  })

  it('keeps V1 valid and marks new context-only handoffs in V2', () => {
    const legacy = sample()
    expect(legacy.schema).toBe(CONTEXT_HANDOFF_SCHEMA)
    expect(legacy).not.toHaveProperty('handoff_mode')
    expect(validatePortableContextHandoff(JSON.parse(serializePortableContextHandoff(legacy)))).toEqual(legacy)
    const legacyReceipt = portableContextHandoffExportReceipt({path:'legacy.json',payload:legacy,files:1,diffTruncated:false})
    expect(legacyReceipt.schema).toBe(CONTEXT_HANDOFF_SCHEMA)
    expect(legacyReceipt).not.toHaveProperty('handoff_mode')

    const contextOnly = buildPortableContextHandoff({objective:'continue from portable context',baseSha:SHA,handoffMode:HANDOFF_CONTEXT_ONLY})
    expect(contextOnly.schema).toBe(CONTEXT_ONLY_HANDOFF_SCHEMA)
    expect(contextOnly.handoff_mode).toBe(HANDOFF_CONTEXT_ONLY)
    expect(validatePortableContextHandoff(JSON.parse(serializePortableContextHandoff(contextOnly)))).toEqual(contextOnly)
    expect(() => validatePortableContextHandoff({...contextOnly,handoff_mode:'NATIVE_SESSION'})).toThrow(/schema is invalid/)
    const contextReceipt = portableContextHandoffExportReceipt({path:'context-v2.json',payload:contextOnly,files:1,diffTruncated:false})
    expect(contextReceipt.schema).toBe(CONTEXT_ONLY_HANDOFF_SCHEMA)
    expect(contextReceipt).toHaveProperty('handoff_mode',HANDOFF_CONTEXT_ONLY)
  })

  it('redacts credentials and home paths before hashing', () => {
    const payload = buildPortableContextHandoff({objective: `Path ${homedir()}`, baseSha: '',
      decisions: ['API_KEY=abcdef1234567890'], diff: 'Bearer abcdefghijklmnopqrstuvwxyz123456'})
    const json = serializePortableContextHandoff(payload)
    expect(json).not.toContain(homedir())
    expect(json).not.toContain('abcdef1234567890')
    expect(json).not.toContain('abcdefghijklmnopqrstuvwxyz123456')
    expect(json).toContain('[redacted]')
    expect(validatePortableContextHandoff(JSON.parse(json))).toEqual(payload)
  })

  it('detects tampering, unknown fields and unredacted handoffs', () => {
    const payload = sample()
    expect(() => validatePortableContextHandoff({...payload, decisions: ['changed']})).toThrow(/hash/)
    expect(() => validatePortableContextHandoff({...payload, extra: true})).toThrow(/fields/)
    const unsafe = {...payload, decisions: ['api_key=abcdef1234567890']}
    const body = {...unsafe} as Record<string, unknown>
    delete body.sha256
    unsafe.sha256 = createHash('sha256').update(JSON.stringify(body, Object.keys(body).sort())).digest('hex')
    expect(() => validatePortableContextHandoff(unsafe)).toThrow(/unredacted/)
  })

  it('bounds the diff by UTF-8 bytes and records truncation without splitting a code point', () => {
    const payload = buildPortableContextHandoff({objective: 'x', baseSha: '', diff: 'á'.repeat(CONTEXT_HANDOFF_MAX_DIFF_BYTES)})
    expect(payload.diff_truncated).toBe(true)
    expect(Buffer.byteLength(payload.diff)).toBeLessThanOrEqual(CONTEXT_HANDOFF_MAX_DIFF_BYTES)
    expect(() => validatePortableContextHandoff({...payload, diff: 'á'.repeat(CONTEXT_HANDOFF_MAX_DIFF_BYTES)})).toThrow(/size/)
  })

  it('caps list items and refuses unsafe file paths and oversized total payloads', () => {
    const payload = buildPortableContextHandoff({objective: 'x', baseSha: '', decisions: Array.from({length: 105}, (_, i) => String(i))})
    expect(payload.decisions).toHaveLength(100)
    for (const path of ['../secret.txt', 'C:/secret.txt', '/secret.txt', 'a\\b']) {
      expect(() => buildPortableContextHandoff({objective: 'x', baseSha: '', allowedFiles: [path]})).toThrow(/paths/)
    }
    expect(() => buildPortableContextHandoff({objective: 'x'.repeat(CONTEXT_HANDOFF_MAX_BYTES), baseSha: ''})).toThrow(/limit/)
  })

  it('requires explicit consent and an allowlisted destination, then rehashes the package', () => {
    const payload = sample()
    expect(() => setPortableHandoffDestination(payload, 'codex', {consent: false, allowedDestinations: ['codex']})).toThrow(/consent/)
    expect(() => setPortableHandoffDestination(payload, 'codex', {consent: true, allowedDestinations: ['claude']})).toThrow(/not allowed/)
    const addressed = setPortableHandoffDestination(payload, 'codex', {consent: true, allowedDestinations: ['codex']})
    expect(addressed.destination).toBe('codex')
    expect(addressed.sha256).not.toBe(payload.sha256)
    expect(validatePortableContextHandoff(addressed)).toEqual(addressed)
  })

  it('builds diffs only from explicitly selected files in a canonical Git workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-context-handoff-'))
    initFixtureGit(root)
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src', 'app.ts'), 'export const value = 1\n')
    await writeFile(join(root, 'private.txt'), 'not selected\n')
    fixtureGit(root, 'add', '--', 'src/app.ts', 'private.txt')
    fixtureGit(root, 'commit', '-qm', 'base')
    await writeFile(join(root, 'src', 'app.ts'), 'export const value = 2\n')
    await writeFile(join(root, 'new.txt'), 'new file\n')
    const payload = await buildPortableContextHandoffFromWorkspace(root, {
      objective: 'review selected files', allowedFiles: ['src/app.ts', 'new.txt'],
    })
    expect(payload.base_sha).toMatch(/^[a-f0-9]{40}$/)
    expect(payload.diff).toContain('value = 1')
    expect(payload.diff).toContain('value = 2')
    expect(payload.diff).toContain('new file')
    expect(payload.diff).not.toContain('not selected')
    expect(validatePortableContextHandoff(payload)).toEqual(payload)
  }, GIT_INTEGRATION_TIMEOUT_MS)

  it('refuses to export selected files when the Git base cannot be verified', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-context-no-git-'))
    await writeFile(join(root, 'selected.txt'), 'selected context')
    await expect(buildPortableContextHandoffFromWorkspace(root, {objective:'review', allowedFiles:['selected.txt']}))
      .rejects.toThrow(/cannot verify the Git base/)
  }, GIT_INTEGRATION_TIMEOUT_MS)

  it('rejects oversized selected files before collecting their contents', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-context-size-'))
    initFixtureGit(root)
    fixtureGit(root, 'commit', '--allow-empty', '-qm', 'base')
    await writeFile(join(root, 'large.txt'), Buffer.alloc(1024 * 1024 + 1, 65))
    await expect(buildPortableContextHandoffFromWorkspace(root, {objective:'review',allowedFiles:['large.txt']}))
      .rejects.toThrow(/exceeds 1 MiB/)
  }, GIT_INTEGRATION_TIMEOUT_MS)

  it('refuses a nested workspace even when its parent has a Git base', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-context-root-'))
    initFixtureGit(root)
    fixtureGit(root, 'commit', '--allow-empty', '-qm', 'base')
    const nested = join(root, 'nested')
    await mkdir(nested)
    await writeFile(join(nested, 'selected.txt'), 'context')
    await expect(buildPortableContextHandoffFromWorkspace(nested, {objective:'review',allowedFiles:['selected.txt']}))
      .rejects.toThrow(/repository root/)
  }, GIT_INTEGRATION_TIMEOUT_MS)

  it('rejects traversal and protected credential paths before reading workspace data', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-context-handoff-'))
    await writeFile(join(root, '.env'), 'API_KEY=abcdef1234567890')
    await expect(buildPortableContextHandoffFromWorkspace(root, {objective:'x', allowedFiles:['../outside.txt']})).rejects.toThrow(/relative/)
    await expect(buildPortableContextHandoffFromWorkspace(root, {objective:'x', allowedFiles:['.env']})).rejects.toThrow(/safe/)
  })

  it('maps native selected files to relative paths and rejects selections outside the project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-context-handoff-'))
    const filePath = join(root, 'src', 'main.ts')
    expect(selectedWorkspaceFiles(root, [filePath])).toEqual(['src/main.ts'])
    expect(() => selectedWorkspaceFiles(root, [join(root, '..', 'outside.ts')])).toThrow(/inside/)
  })
})
