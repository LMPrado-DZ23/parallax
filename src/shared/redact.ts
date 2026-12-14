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
  /(?<![A-Za-z0-9_-])sk_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /(?<![A-Za-z0-9_-])SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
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
  // Only quoted literals count as a value: `apiKey = process.env.X` and
  // `apiKey: getKey()` are code, not secrets.
  /(\b(?:access_token|refresh_token|id_token|api[_-]?key|client_secret|password|passwd|secret|token)\b\s*[:=]\s*)["'][^"'\s]{8,}["']/gi,
  // Credentials inside a URL: postgres://user:pass@host → postgres://[redacted]@host
  /([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi,
  // Bare SECRET=value lines (env files, tfvars): only for credential-ish names.
  /^([ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|APIKEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*[ \t]*=[ \t]*)([A-Za-z0-9+/=_.-]{16,})[ \t]*$/gm,
]

/** Replaces anything that looks like a credential with [redacted]. */
export function redactSecrets(text: string): string {
  let out = text
  // Patterns may capture a prefix to keep (e.g. `password: `); it stays. For
  // patterns with no group the second argument is the offset, not a string.
  for (const pattern of PATTERNS) {
    out = out.replace(pattern, (_match, first: unknown) => `${typeof first === 'string' ? first : ''}[redacted]`)
  }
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
export function createRedactingEmitter(
  emit: (text: string) => void,
  hold = 48,
  maxHold = 4096,
): { push(text: string): void; flush(): void } {
  let held = ''
  const release = () => {
    if (held.length > maxHold) {
      // Pathological run without any boundary: release it redacted rather than
      // holding memory forever.
      emit(redactSecrets(held))
      held = ''
      return
    }
    if (held.length <= hold) return
    let cut = held.length - hold
    // Never cut inside a token: step back to the previous whitespace, so a
    // credential that starts in the held tail is never split across emits.
    while (cut > 0 && !/\s/.test(held[cut - 1] ?? '')) cut--
    if (cut <= 0) return
    emit(redactSecrets(held.slice(0, cut)))
    held = held.slice(cut)
  }
  return {
    push(text: string) {
      held += text
      release()
    },
    flush() {
      if (!held) return
      const out = redactSecrets(held)
      held = ''
      if (out) emit(out)
    },
  }
}
