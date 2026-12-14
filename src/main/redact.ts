// Strips credential-shaped strings before they reach the renderer, the disk or a log.
// Provider errors and CLI stderr are third-party text: they must never be trusted to
// be secret-free.
const PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{12,}/g,
  /sk-or-v1-[A-Za-z0-9]+/g,
  /gh[pousr]_[A-Za-z0-9]{16,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:access_token|refresh_token|id_token|api[_-]?key|client_secret|authorization)\b\s*[:=]\s*"?[^\s",}]{8,}"?/gi,
]

/** Replaces anything that looks like a credential with [redacted]. */
export function redactSecrets(text: string): string {
  let out = text
  for (const pattern of PATTERNS) out = out.replace(pattern, '[redacted]')
  return out
}

/** Redacts and bounds a third-party string before it is stored or shown. */
export function sanitizeExternal(text: string, limit = 300): string {
  return redactSecrets(text).slice(0, limit)
}
