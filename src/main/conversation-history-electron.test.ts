import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'
import { expect, it } from 'vitest'

// Opt-in because Electron needs a working desktop session. Uses a fresh local
// profile and file origin. No provider or network requests are needed.
it.skipIf(process.env.PARALLAX_TEST_ELECTRON !== '1')('persists and reads only the selected conversation in Chromium', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parallax-history-test-'))
  try {
    const page = join(dir, 'index.html')
    writeFileSync(page, '<!doctype html><title>Local history test</title>')
    const entry = join(dir, 'main.cjs')
    buildSync({ stdin: { resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `
      import { app, BrowserWindow, session } from 'electron'
      import { writeFileSync } from 'node:fs'
      import { bindConversationHistoryNavigation, createScopedIndexedDbReader } from './conversation-history-indexeddb'
      import { ConversationHistoryConsent } from './conversation-history-consent'
      const dir = ${JSON.stringify(dir)}
      const page = ${JSON.stringify(page)}
      const url = ${JSON.stringify(pathToFileURL(page).href)}
      app.setPath('userData', dir)
      app.commandLine.appendSwitch('disable-background-networking')
      app.disableHardwareAcceleration()
      app.on('window-all-closed', () => {})
      app.whenReady().then(async () => {
        session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']}, (_details, done) => done({cancel:true}))
        let win = new BrowserWindow({show:false, webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
        await win.loadFile(page)
        await win.webContents.executeJavaScript(\`new Promise((resolve,reject) => {
          const open = indexedDB.open('keyval-store');
          open.onupgradeneeded = () => open.result.createObjectStore('keyval');
          open.onerror = reject;
          open.onsuccess = () => { const db=open.result; const tx=db.transaction('keyval','readwrite');
            tx.objectStore('keyval').put({state:{sessions:{one:{id:'one',systemPrompt:'private',messages:[{role:'user',content:'visible',context:'private'}]},two:{id:'two',messages:[{role:'user',content:'other'}]}}}},'parallax-state');
            tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=reject; };
        })\`)
        win.destroy()
        win = new BrowserWindow({show:false, webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
        await win.loadFile(page)
        const result = await createScopedIndexedDbReader(() => win, url)('one')
        if (JSON.stringify(result)!==JSON.stringify({id:'one',messages:[{role:'user',content:'visible'}]})) throw new Error('projection mismatch')
        const consent = new ConversationHistoryConsent({readSession:createScopedIndexedDbReader(() => win, url), confirm:async () => true})
        bindConversationHistoryNavigation(win.webContents, () => consent.revokeAll())
        const grant = await consent.requestAccess('one')
        if (grant.status !== 'granted') throw new Error('grant missing')
        await win.loadFile(page)
        let denied = false
        try { await consent.read(grant.capability, 'one') } catch { denied = true }
        if (!denied) throw new Error('navigation did not revoke grant')
        win.destroy()
        writeFileSync(${JSON.stringify(join(dir, 'passed'))}, 'CHROMIUM_INDEXEDDB_PASS')
        app.exit(0)
      }).catch(error => { writeFileSync(${JSON.stringify(join(dir, 'failure'))}, String(error?.stack ?? error)); app.exit(1) })
    ` }, outfile: entry, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], minify: true })
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const electronPath: unknown = createRequire(import.meta.url)('electron')
    if (typeof electronPath !== 'string') throw new Error('Electron executable path is unavailable')
    const result = spawnSync(electronPath, [entry], { env, encoding: 'utf8', timeout: 60_000, windowsHide: true })
    expect({ status: result.status, error: result.error?.message, output: existsSync(join(dir, 'passed')),
      failure: existsSync(join(dir, 'failure')) ? readFileSync(join(dir, 'failure'), 'utf8') : undefined,
      stderr: result.stderr }).toMatchObject({ status: 0, output: true })
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
}, 75_000)
