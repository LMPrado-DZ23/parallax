/** A saved credential must never be reused for a different origin. */
export function needsReplacementCredential(
  auth: string, originalUrl: string, nextUrl: string, credential: string,
): boolean {
  if (auth !== 'api_key' && auth !== 'cookie') return false
  if (credential.trim()) return false
  try {
    const original = new URL(originalUrl)
    const next = new URL(nextUrl)
    return !['http:', 'https:'].includes(next.protocol) || original.origin !== next.origin
  } catch {
    return true
  }
}
