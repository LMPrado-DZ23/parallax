// Which pages may call the privileged IPC bridge. Pure so it can be tested
// without Electron.
export function isTrustedRendererUrl(raw: string, devServerUrl: string | undefined, entryPath: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (devServerUrl) {
    try {
      return url.origin === new URL(devServerUrl).origin
    } catch {
      return false
    }
  }
  if (url.protocol !== 'file:') return false
  try {
    const expected = entryPath.replace(/\\/g, '/').toLowerCase()
    const actual = decodeURIComponent(url.pathname).replace(/\\/g, '/').toLowerCase()
    return actual === expected || actual === `/${expected}`
  } catch {
    return false
  }
}
