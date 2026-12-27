/** Capture identities by value before displaying a native consent dialog. */
export function captureRuntimeConsentScope(
  getState: () => {host: unknown; workspace: {projectId:string; path:string} | null; window: {isDestroyed():boolean} | null},
): () => boolean {
  const initial=getState()
  const projectId=initial.workspace?.projectId
  const path=initial.workspace?.path
  const host=initial.host
  const window=initial.window
  return () => {
    const current=getState()
    return Boolean(host && projectId && path && window && !window.isDestroyed()
      && current.host===host && current.window===window
      && current.workspace?.projectId===projectId && current.workspace?.path===path)
  }
}
