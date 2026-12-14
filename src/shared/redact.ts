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
  /(?<![A-Za-z0-9_-])ya29\.[A-Za-z0-9._-]{10,}/g,
  /(?<![A-Za-z0-9_-])1\/\/[A-Za-z0-9_-]{16,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  // A key cut off by a truncated stream, or split between two channels: its open
  // start runs to the end of the text, and base64 lines before a lone END go too.
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*$/g,
  // A lone END takes its whole paragraph with it, however short the key lines are.
  /(?:^|(?<=\n\n))(?:(?!\n\n)[\s\S])*?-----END [A-Z ]*PRIVATE KEY-----/g,
  // A bearer token is long and opaque; "Bearer authentication" is prose, not a secret.
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  // Only quoted literals count as a value: `apiKey = process.env.X` and
  // `apiKey: getKey()` are code, not secrets.
  // "api_key": "…" | password: value | SECRET_KEY = "…" — quoted or bare key,
  // quoted or bare value. A bare value needs 12+ chars with a digit and cannot
  // contain '.', '(' or ')' so `apiKey = process.env.X` and `getKey()` are safe.
  // Credentials inside a URL: postgres://user:pass@host → postgres://[redacted]@host
  // The scheme is capped at 32 characters, which keeps this linear on long unbroken text.
  /([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/:@]+:[^\s/@]+@/gi,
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
  // `name: value` / `"name": "value"`. A bare value is masked only when it
  // looks like a secret (has a digit, or is all lowercase/uppercase); mixed-case
  // identifiers and types (requestToken, RefreshTokenPayload) stay intact.
  out = out.replace(
    /(?<![A-Za-z0-9_-])(["']?(?:(?:access|refresh|id)[ _-]?token|api[ _-]?key|client[ _-]?secret|password|passwd|secret(?:[ _-]?key)?|token)["']?\s*[:=]\s*)(?:"([^"\s]{8,})"|'([^'\s]{8,})'|([A-Za-z0-9_~+/-]{12,})(?=[\s,;'"}\]]|$))/gi,
    (match, prefix: string, dq?: string, sq?: string, bare?: string) => {
      if (dq !== undefined || sq !== undefined) return `${prefix}[redacted]`
      const value = bare ?? ''
      const looksSecret = /[0-9]/.test(value) || /^[a-z0-9_~+/-]+$/.test(value) || /^[A-Z0-9_~+/-]+$/.test(value)
      return looksSecret ? `${prefix}[redacted]` : match
    },
  )
  return out
}

/** Redacts and bounds a third-party string before it is stored or shown. */
export function sanitizeExternal(text: string, limit = 300): string {
  return redactSecrets(text).slice(0, limit)
}

/**
 * Buffers a whole turn and emits it already redacted. Streaming slice by slice
 * cannot be made safe: a credential like `Bearer <token>` spans a space, so any
 * earlier cut can emit its prefix and leave the value unrecognisable.
 */
export function createRedactingEmitter(emit: (text: string) => void): { push(text: string): void; flush(): void } {
  let held = ''
  return {
    push(text: string) {
      held += text
    },
    flush() {
      if (!held) return
      const out = redactSecrets(held)
      held = ''
      if (out) emit(out)
    },
  }
}

const KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g
const KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/g

/**
 * Streams text one paragraph at a time, each redacted whole. A cut only happens
 * at a blank line ("\n\n"): single-line credentials (a bearer token, a URL, a
 * `KEY=value` line) never cross one. A private key block may contain blank
 * lines, so while one is open nothing is released, and a cut never lands before
 * the end of the last closed block. Memory is bounded by the caller's limit on
 * the answer size; redactSecrets is linear, so a long unbroken text is fine.
 */
export function createParagraphRedactor(emit: (text: string) => void): { push(text: string): void; flush(): void } {
  let held = ''
  const release = (upTo: number) => {
    const out = redactSecrets(held.slice(0, upTo))
    held = held.slice(upTo)
    if (out) emit(out)
  }
  /** Where a cut may start: after the last closed key block, or -1 while one is still open. */
  const safeFrom = (): number => {
    const begins = Array.from(held.matchAll(KEY_BEGIN), (m) => m.index)
    if (!begins.length) return 0
    const ends = Array.from(held.matchAll(KEY_END), (m) => m.index + m[0].length)
    const lastBegin = begins[begins.length - 1]
    const lastEnd = ends.length ? ends[ends.length - 1] : -1
    return lastEnd > lastBegin ? lastEnd : -1
  }
  return {
    push(text: string) {
      held += text
      const from = safeFrom()
      if (from < 0) return
      const cut = held.lastIndexOf('\n\n')
      if (cut >= from) release(cut + 2)
    },
    flush() {
      if (held) release(held.length)
    },
  }
}

/**
 * Streams response text while guaranteeing that the exact credential sent with
 * the request never reaches the output, even when it is split across chunks.
 * Any tail that could be the beginning of the credential is held back.
 */
export function createSecretStream(emit: (text: string) => void, secret: string): { push(text: string): void; flush(): void } {
  let pending = ''
  const safeCut = (): number => {
    if (!secret) return pending.length
    const max = Math.min(secret.length - 1, pending.length)
    for (let k = max; k > 0; k--) {
      if (pending.endsWith(secret.slice(0, k))) return pending.length - k
    }
    return pending.length
  }
  const release = (all: boolean) => {
    if (!pending) return
    pending = secret ? pending.split(secret).join('[redacted]') : pending
    const cut = all ? pending.length : safeCut()
    if (cut <= 0) return
    const out = redactSecrets(pending.slice(0, cut))
    pending = pending.slice(cut)
    if (out) emit(out)
  }
  return {
    push(text: string) {
      pending += text
      release(false)
    },
    flush() {
      release(true)
    },
  }
}
