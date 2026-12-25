import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'

const require = createRequire(import.meta.url)
const {_electron} = require(process.env.PARALLAX_PLAYWRIGHT_MODULE || 'playwright')
const root = await mkdtemp(join(tmpdir(), 'parallax-desktop-smoke-'))
const profile = join(root, 'profile')
await mkdir(profile)
await mkdir(join(root, 'local-data'))
await mkdir(join(root, 'bridge'))
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|APPDATA|LOCALAPPDATA|USERPROFILE)$/i.test(key)))
Object.assign(env, {PARALLAX_USER_DATA:profile, PARALLAX_DATA_DIR:join(root, 'local-data'), AI_BRIDGE_HOME:join(root, 'bridge')})
let app
try {
  app = await _electron.launch({executablePath:resolve(process.argv[2] || 'dist/release-v41-fresh/win-unpacked/Parallax.exe'), env, timeout:60000})
  const page = await app.firstWindow({timeout:60000})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', {name, exact:true})
  await button('Agentes').click({timeout:30000})
  await button('Ferramentas e auditoria').click()
  await page.getByRole('heading', {name:'Ferramentas e auditoria'}).waitFor()
  await button('Projetos e missões').click()
  await button('Inferência').click()
  // Exercise the actual preload → Electron IPC → packaged sidecar path.
  // Both operations are local and do not start an inference request.
  const services = await page.evaluate(async () => {
    const bridge = (globalThis).parallax
    const [provider, runtime] = await Promise.all([
      bridge.providerBridge.call('state'), bridge.agentRuntime.status(),
    ])
    return {provider, runtime}
  })
  assert.ok(Array.isArray(services.provider?.providers), 'provider inventory must be available locally')
  assert.equal(services.runtime?.connected, true)
  assert.deepEqual(errors, [])
  console.log('PASS packaged Electron navigation in temporary profile')
} finally {
  await app?.close().catch(() => undefined)
  await rm(root, {recursive:true, force:true, maxRetries:10, retryDelay:200})
}
