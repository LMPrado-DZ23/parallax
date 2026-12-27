import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { expect, it } from 'vitest'

// Opt-in local Electron smoke test. No provider requests or network access.
it.skipIf(process.env.PARALLAX_TEST_ELECTRON !== '1')('reads live renderer state and revokes on navigation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parallax-live-history-'))
  try {
    const page = join(dir, 'index.html')
    const entry = join(dir, 'main.cjs')
    const resultFile = join(dir, 'result')
    writeFileSync(page, '<!doctype html><script>window.live = { id: "one", messages: [{role:"user",content:"initial"}] }</script>')
    buildSync({ stdin: { resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `
      import { app, BrowserWindow } from 'electron'
      import { writeFileSync } from 'node:fs'
      import { LiveConversationHistoryReader } from './conversation-history-live'
      import { ConversationHistoryConsent } from './conversation-history-consent'
      import { bindConversationHistoryNavigation } from './conversation-history-navigation'
      app.setPath('userData', ${JSON.stringify(dir)})
      app.commandLine.appendSwitch('disable-background-networking')
      app.disableHardwareAcceleration()
      app.whenReady().then(async () => {
        const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
        await win.loadFile(${JSON.stringify(page)})
        const reader = new LiveConversationHistoryReader((request, id) => {
          void win.webContents.executeJavaScript('window.live').then(value => reader.receive(request, value))
        })
        const consent = new ConversationHistoryConsent({ readSession: id => reader.read(id), confirm: async () => true })
        bindConversationHistoryNavigation(win.webContents, () => { consent.revokeAll(); reader.cancel() })
        const grant = await consent.requestAccess('one')
        if (grant.status !== 'granted') throw new Error('grant missing')
        await win.webContents.executeJavaScript('window.live.messages[0].content = "current"')
        const result = await consent.read(grant.capability, 'one')
        if (result.messages[0].content !== 'current') throw new Error('stale read')
        await win.loadFile(${JSON.stringify(page)})
        let denied = false
        try { await consent.read(grant.capability, 'one') } catch { denied = true }
        if (!denied) throw new Error('grant survived navigation')
        writeFileSync(${JSON.stringify(resultFile)}, 'PASS')
        app.exit(0)
      }).catch(error => { writeFileSync(${JSON.stringify(resultFile)}, String(error.stack)); app.exit(1) })
    ` }, outfile: entry, bundle: true, platform: 'node', format: 'cjs', external: ['electron'] })
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const electron: unknown = createRequire(import.meta.url)('electron')
    if (typeof electron !== 'string') throw new Error('Electron unavailable')
    const result = spawnSync(electron, [entry], { env, encoding: 'utf8', timeout: 60000, windowsHide: true })
    expect({ status: result.status, output: readFileSync(resultFile, 'utf8'), stderr: result.stderr }).toMatchObject({ status: 0, output: 'PASS' })
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
}, 75000)
