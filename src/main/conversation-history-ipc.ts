import type { BrowserWindow, IpcMain, IpcMainEvent } from 'electron'
import type { LiveConversationHistoryReader } from './conversation-history-live'

/** Bind the desktop-only channels to the current trusted main frame. */
export function bindConversationHistoryIpc(ipc: IpcMain, dependencies: {
  window: () => BrowserWindow | null
  trusted: (event: IpcMainEvent) => boolean
  revoke: () => void
  reader: Pick<LiveConversationHistoryReader, 'receive' | 'cancel'>
}) {
  const allowed = (event: IpcMainEvent) => {
    const window = dependencies.window()
    return !!window && !window.isDestroyed() && event.sender === window.webContents
      && event.senderFrame === window.webContents.mainFrame && dependencies.trusted(event)
  }
  const invalidate = (event: IpcMainEvent, payload: unknown) => {
    event.returnValue = false
    if (!allowed(event) || payload !== null) return
    dependencies.revoke()
    dependencies.reader.cancel()
    event.returnValue = true
  }
  const response = (event: IpcMainEvent, requestId: unknown, value: unknown) => {
    if (allowed(event)) dependencies.reader.receive(requestId, value)
  }
  ipc.on('conversation-history:state', invalidate)
  ipc.on('conversation-history:response', response)
  return () => {
    ipc.removeListener('conversation-history:state', invalidate)
    ipc.removeListener('conversation-history:response', response)
  }
}
