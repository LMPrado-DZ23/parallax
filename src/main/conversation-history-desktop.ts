import { dialog, type BrowserWindow } from 'electron'
import { ConversationHistoryConsent, type ConversationHistoryDependencies } from './conversation-history-consent'

/**
 * Creates a desktop-owned consent service. The caller supplies the trusted
 * persisted-session reader; this adapter never accepts a renderer confirmation.
 */
export function createDesktopConversationHistoryConsent(
  getTrustedWindow: () => BrowserWindow | null,
  readSession: ConversationHistoryDependencies['readSession'],
): ConversationHistoryConsent {
  return new ConversationHistoryConsent({
    readSession,
    async confirm(disclosure, signal) {
      const window = getTrustedWindow()
      if (!window || window.isDestroyed() || signal.aborted) return false
      const result = await dialog.showMessageBox(window, {
        signal,
        type: 'question',
        title: 'Parallax — acesso ao histórico',
        message: disclosure.message,
        detail: disclosure.detail,
        buttons: ['Cancelar', 'Autorizar leitura'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      return result.response === 1 && !window.isDestroyed() && getTrustedWindow() === window
    },
  })
}
