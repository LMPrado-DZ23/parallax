import { runInNewContext } from 'node:vm'
import * as nodeUrl from 'node:url'
import { EventEmitter } from 'node:events'
import { buildSync } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'
import { bindConversationHistoryNavigation, createScopedIndexedDbReader } from './conversation-history-indexeddb'
import { ConversationHistoryConsent } from './conversation-history-consent'
import type { BrowserWindow, WebContents } from 'electron'

const url = 'file:///app/renderer/index.html'

// Model the IndexedDB request callbacks without giving the script access to
// Node globals. This exercises the actual serialized script, including the
// bundled version below. It is not a substitute for Chromium persistence.
function database(record: unknown) {
  const get = vi.fn((key: string) => {
    expect(key).toBe('parallax-state')
    const request = { result: record, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  })
  const close = vi.fn()
  const open = vi.fn((name: string) => {
    expect(name).toBe('keyval-store')
    const request = { result: { close, transaction: (store: string, mode: string) => {
      expect([store, mode]).toEqual(['keyval', 'readonly'])
      return { objectStore: () => ({ get }) }
    } }, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  })
  return { indexedDB: { open }, get, close }
}

function windowFor(execute: (script: string) => Promise<unknown>) {
  let current = url
  const window = { isDestroyed: () => false, webContents: {
    getURL: () => current,
    executeJavaScriptInIsolatedWorld: (_world: number, scripts: Array<{ code: string }>) => execute(scripts[0].code),
  } } as unknown as BrowserWindow
  return { window, navigate: (next: string) => { current = next } }
}

describe('scoped desktop IndexedDB reader', () => {
  it('runs serialized code from the production bundler in an isolated context and projects only the selected conversation', async () => {
    const bundle = buildSync({ entryPoints: [nodeUrl.fileURLToPath(new URL('./conversation-history-indexeddb.ts', import.meta.url))],
      bundle: true, platform: 'node', format: 'cjs', minify: true, write: false }).outputFiles[0].text
    const exports: Record<string, unknown> = {}
    const module = { exports }
    runInNewContext(bundle, { exports, module, URL, require: (name: string) => {
      if (name === 'node:url') return nodeUrl
      throw new Error('unexpected dependency')
    } })
    const factory = module.exports.createScopedIndexedDbReader as typeof createScopedIndexedDbReader
    const db = database({ state: { providers: [{ secret: 'private' }], sessions: {
      selected: { id: 'selected', systemPrompt: 'private', messages: [{ role: 'user', content: 'hello', context: 'private' }] },
      other: { id: 'other', messages: [{ role: 'assistant', content: 'other private' }] },
    } } })
    const { window } = windowFor(async script => runInNewContext(script, { indexedDB: db.indexedDB }))
    const result = await factory(() => window, url)('selected')
    expect(JSON.stringify(result)).toBe(JSON.stringify({ id: 'selected', messages: [{ role: 'user', content: 'hello' }] }))
    expect(db.get).toHaveBeenCalledOnce()
  })

  it('rejects invalid IDs and navigation before or during a read', async () => {
    let finish!: (value: unknown) => void
    const execute = vi.fn(() => new Promise(resolve => { finish = resolve }))
    const { window, navigate } = windowFor(execute)
    const read = createScopedIndexedDbReader(() => window, url)
    await expect(read('../other')).rejects.toThrow('Invalid')
    const pending = read('selected')
    navigate('https://untrusted.invalid/')
    finish({ id: 'selected', messages: [] })
    await expect(pending).rejects.toThrow('changed')
    await expect(read('selected')).rejects.toThrow('unavailable')
    expect(execute).toHaveBeenCalledOnce()
  })

  it('revokes grants on main-frame navigation, including a same-URL reload', async () => {
    const service = new ConversationHistoryConsent({
      readSession: async id => ({ id, messages: [{ role: 'user', content: 'visible' }] }),
      confirm: async () => true,
    })
    const contents = new EventEmitter()
    bindConversationHistoryNavigation(contents as unknown as WebContents, () => service.revokeAll())
    const grant = await service.requestAccess('selected')
    if (grant.status !== 'granted') throw new Error('Expected grant')
    contents.emit('did-start-navigation', {}, url, false, false)
    expect((await service.read(grant.capability, 'selected')).conversation_id).toBe('selected')
    contents.emit('did-start-navigation', {}, url, false, true)
    await expect(service.read(grant.capability, 'selected')).rejects.toThrow('denied')
  })
})
