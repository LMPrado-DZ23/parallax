// Strips credential-shaped strings before they reach the renderer, the disk or a log.
// Provider errors and CLI stderr are third-party text: they must never be trusted to
// be secret-free.
//
// Word boundaries matter: `/sk-…/` without one turns "task-orchestration" into
// "ta[redacted]", which would corrupt ordinary prose and code. Every pattern here
// requires the credential to start at a non-alphanumeric boundary.
const PATTERNS: RegExp[] = [
  /(?<![A-Za-z0-9_-])sk-or-v1-[A-Za-z0-9]+/g,
  /(?<![A-Za-z0-9_-])sk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{12,}/g,
  /(?<![A-Za-z0-9_-])gh[pousr]_[A-Za-z0-9]{16,}/g,
  /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{30,}/g,
  /(?<![A-Za-z0-9_-])GOCSPX-[A-Za-z0-9_-]{20,}/g,
  /(?<![A-Za-z0-9_-])AKIA[0-9A-Z]{16}/g,
  /(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{30,}/g,
  /(?<![A-Za-z0-9_-])xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  // A bearer token is long and opaque; "Bearer authentication" is prose, not a secret.
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:access_token|refresh_token|id_token|api[_-]?key|client_secret)\b\s*[:=]\s*"?[^\s",}]{8,}"?/gi,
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

/**
 * Streams text through the redactor while holding back a short tail, so a
 * credential split across two chunks is still seen whole. Call flush() at the end.
 */
export function createRedactingEmitter(emit: (text: string) => void, hold = 48): { push(text: string): void; flush(): void } {
  let held = ''
  return {
    push(text: string) {
      held += text
      if (held.length <= hold) return
      const cut = held.length - hold
      emit(redactSecrets(held.slice(0, cut)))
      held = held.slice(cut)
    },
    flush() {
      if (!held) return
      const out = redactSecrets(held)
      held = ''
      if (out) emit(out)
    },
  }
}
