import type { WebContents } from 'electron'

export function bindConversationHistoryNavigation(contents: WebContents, revoke: () => void): void {
  contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) revoke()
  })
}
