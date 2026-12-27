import { contextBridge, ipcRenderer } from 'electron'

export function exposeConversationHistory() {
  contextBridge.exposeInMainWorld('parallaxHistoryState', {
    invalidate: (): boolean => ipcRenderer.sendSync('conversation-history:state', null) === true,
    registerReader: (reader: (id: string) => unknown): void => {
      ipcRenderer.removeAllListeners('conversation-history:read-live')
      ipcRenderer.on('conversation-history:read-live', (_event, requestId: string, id: string) => {
        let value: unknown = null
        try { value = reader(id) } catch { /* unavailable */ }
        ipcRenderer.send('conversation-history:response', requestId, value)
      })
    },
  })
}
