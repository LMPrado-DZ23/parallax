import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { expect, it } from 'vitest'

it.skipIf(process.env.PARALLAX_TEST_ELECTRON !== '1')('exercises production history IPC and preload in Electron', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parallax-history-ipc-'))
  try {
    const page = join(dir, 'index.html')
    const preload = join(dir, 'preload.cjs')
    const entry = join(dir, 'main.cjs')
    const resultFile = join(dir, 'result')
    writeFileSync(page, '<!doctype html><title>History IPC test</title>')
    const resolveDir = fileURLToPath(new URL('.', import.meta.url))
    buildSync({ stdin: { resolveDir, contents: `import { exposeConversationHistory } from '../preload/conversation-history'; exposeConversationHistory()` },
      outfile: preload, bundle: true, platform: 'node', format: 'cjs', external: ['electron'] })
    buildSync({ stdin: { resolveDir, contents: `
      import { app, BrowserWindow, ipcMain } from 'electron'
      import { writeFileSync } from 'node:fs'
      import { bindConversationHistoryIpc } from './conversation-history-ipc'
      import { LiveConversationHistoryReader } from './conversation-history-live'
      import { ConversationHistoryConsent } from './conversation-history-consent'
      import { bindConversationHistoryNavigation } from './conversation-history-navigation'
      app.setPath('userData', ${JSON.stringify(dir)})
      app.commandLine.appendSwitch('disable-background-networking')
      app.disableHardwareAcceleration()
      app.whenReady().then(async () => {
        const win = new BrowserWindow({ show: false, webPreferences: { preload: ${JSON.stringify(preload)}, sandbox: true, contextIsolation: true, nodeIntegration: false } })
        const reader = new LiveConversationHistoryReader((request, id) => win.webContents.send('conversation-history:read-live', request, id))
        const consent = new ConversationHistoryConsent({ readSession: id => reader.read(id), confirm: async () => true })
        bindConversationHistoryIpc(ipcMain, { window: () => win, trusted: event => event.senderFrame?.url === win.webContents.getURL(), revoke: () => consent.revokeAll(), reader })
        bindConversationHistoryNavigation(win.webContents, () => { consent.revokeAll(); reader.cancel() })
        await win.loadFile(${JSON.stringify(page)})
        await win.webContents.executeJavaScript('window.current = {id:"one",messages:[{role:"user",content:"visible"}]}; window.parallaxHistoryState.registerReader(id => id === current.id ? current : null)')
        const grant = await consent.requestAccess('one')
        if (grant.status !== 'granted') throw new Error('grant denied')
        const result = await consent.read(grant.capability, 'one')
        if (result.messages[0].content !== 'visible') throw new Error('read mismatch')
        await win.webContents.executeJavaScript('window.parallaxHistoryState.invalidate()')
        let denied = false
        try { await consent.read(grant.capability, 'one') } catch { denied = true }
        if (!denied) throw new Error('revocation failed')
        const second = await consent.requestAccess('one')
        if (second.status !== 'granted') throw new Error('second grant denied')
        await win.loadFile(${JSON.stringify(page)})
        denied = false
        try { await consent.read(second.capability, 'one') } catch { denied = true }
        if (!denied) throw new Error('navigation failed to revoke')
        writeFileSync(${JSON.stringify(resultFile)}, 'PASS'); app.exit(0)
      }).catch(error => { writeFileSync(${JSON.stringify(resultFile)}, String(error.stack)); app.exit(1) })
    ` }, outfile: entry, bundle: true, platform: 'node', format: 'cjs', external: ['electron'] })
    const electron: unknown = createRequire(import.meta.url)('electron')
    if (typeof electron !== 'string') throw new Error('Electron unavailable')
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    const run = spawnSync(electron, [entry], { env, encoding: 'utf8', timeout: 60000, windowsHide: true })
    expect({ status: run.status, result: readFileSync(resultFile, 'utf8'), stderr: run.stderr }).toMatchObject({ status: 0, result: 'PASS' })
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
}, 75000)
