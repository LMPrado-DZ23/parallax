import { pathToFileURL } from 'node:url'
import type { BrowserWindow, WebContents } from 'electron'

// The main tsconfig has no DOM library. These declarations describe only the
// Chromium APIs used by the serialized function and emit no runtime code.
declare const indexedDB: {
  open(name: string): {
    onupgradeneeded: (() => void) | null
    onerror: (() => void) | null
    onblocked: (() => void) | null
    onsuccess: (() => void) | null
    transaction: { abort(): void } | null
    result: {
      close(): void
      transaction(store: string, mode: string): {
        oncomplete: (() => void) | null
        onerror: (() => void) | null
        onabort: (() => void) | null
        objectStore(name: string): { get(key: string): {
          onsuccess: (() => void) | null
          onerror: (() => void) | null
          result?: { state?: { sessions?: Record<string, { id?: unknown; title?: unknown; messages?: Array<{ role?: unknown; content?: unknown }> }> } }
        } }
      }
    }
  }
}

// Runs in a separate JavaScript world on the app origin. The persisted Zustand
// record contains other settings, so only the selected message projection may
// cross the world boundary. No caller supplies a database, key or script.
function readSelectedSession(id: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Conversation unavailable'))
    const open = indexedDB.open('keyval-store')
    open.onupgradeneeded = () => { open.transaction?.abort() }
    open.onerror = fail
    open.onblocked = fail
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('keyval', 'readonly')
        const request = tx.objectStore('keyval').get('parallax-state')
        tx.oncomplete = () => db.close()
        tx.onerror = () => { db.close(); fail() }
        tx.onabort = () => { db.close(); fail() }
        request.onerror = fail
        request.onsuccess = () => {
          const sessions = request.result?.state?.sessions
          if (!sessions || typeof sessions !== 'object' || !Object.prototype.hasOwnProperty.call(sessions, id)) return fail()
          const session = sessions[id]
          if (!session || session.id !== id || !Array.isArray(session.messages) || session.messages.length > 500) return fail()
          const messages = []
          let size = 0
          for (const message of session.messages) {
            if (!message || (message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string') return fail()
            size += message.content.length
            if (size > 256 * 1024) return fail()
            messages.push({ role: message.role, content: message.content })
          }
          const title = typeof session.title === 'string' ? session.title.slice(0, 120) : undefined
          resolve({ id, messages, ...(title === undefined ? {} : { title }) })
        }
      } catch { db.close(); fail() }
    }
  })
}

export function createScopedIndexedDbReader(getWindow: () => BrowserWindow | null, rendererUrl: string) {
  const expected = new URL(rendererUrl).href.split('#')[0].split('?')[0]
  return async (id: string): Promise<unknown> => {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid conversation ID')
    const window = getWindow()
    const trusted = () => !!window && !window.isDestroyed() && getWindow() === window
      && window.webContents.getURL().split('#')[0].split('?')[0] === expected
    if (!window || !trusted()) throw new Error('Trusted Parallax desktop is unavailable')
    const script = `(${readSelectedSession.toString()})(${JSON.stringify(id)})`
    const result = await window.webContents.executeJavaScriptInIsolatedWorld(1004, [{ code: script }])
    if (!trusted()) throw new Error('Trusted Parallax desktop changed')
    return result
  }
}

export function rendererFileUrl(path: string): string { return pathToFileURL(path).href }

export function bindConversationHistoryNavigation(contents: WebContents, revoke: () => void): void {
  contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) revoke()
  })
}
