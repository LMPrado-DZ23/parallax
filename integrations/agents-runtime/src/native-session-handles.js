import {randomBytes} from 'node:crypto';

const SCOPE_KEYS = ['principal', 'account', 'project', 'host', 'runtime'];
const opaque = value => typeof value === 'string' && Boolean(value.trim()) && value.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(value);

function scopeKey(scope) {
  if (!scope || SCOPE_KEYS.some(key => !opaque(scope[key]))) throw new TypeError('Complete authenticated session scope is required');
  return JSON.stringify(SCOPE_KEYS.map(key => scope[key]));
}

function validateLifetime(ttlMs) {
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 86_400_000) {
    throw new TypeError('A bounded native session lifetime is required');
  }
}

/** Process-local handle vault. The trusted host supplies authenticated scope and
 * the session ID returned by session/new, never a caller-supplied native ID.
 * Handles do not survive restart and cannot establish continuity across hosts. */
export class NativeSessionHandles {
  #records = new Map();
  #clock;
  #limit;
  constructor({clock = Date.now, limit = 256} = {}) {
    if (typeof clock !== 'function' || !Number.isSafeInteger(limit) || limit < 1 || limit > 4096) throw new TypeError('Invalid handle vault options');
    this.#clock = clock;
    this.#limit = limit;
  }
  issue({scope, sessionId, supportsLoad, ttlMs}) {
    const binding = scopeKey(scope);
    validateLifetime(ttlMs);
    if (supportsLoad !== true || !opaque(sessionId)) {
      throw new TypeError('Supported native session and bounded lifetime are required');
    }
    const now = this.#clock();
    for (const [key, record] of this.#records) if (record.expires <= now) this.#records.delete(key);
    if (this.#records.size >= this.#limit) throw new Error('Native session handle capacity reached');
    const handle = randomBytes(32).toString('base64url');
    this.#records.set(handle, {binding, sessionId, expires: now + ttlMs});
    return handle;
  }
  resolve(handle, scope) {
    const binding = scopeKey(scope);
    const record = this.#records.get(handle);
    if (!record || record.binding !== binding || record.expires <= this.#clock()) throw new Error('Native session handle unavailable');
    return record.sessionId;
  }
  revoke(handle, scope) {
    this.resolve(handle, scope);
    this.#records.delete(handle);
  }
}

/** Host-side adapter. Scope must come from the authenticated host, not tool input.
 * Native IDs remain inside the host; the public result is an opaque local handle. */
export async function createScopedNativeSession({agent, vault, scope, cwd, ttlMs, timeoutMs}) {
  scopeKey(scope);
  if (agent?.session?.agentCapabilities?.loadSession !== true) {
    return {continuity:'HANDOFF_CONTEXT_ONLY'};
  }
  validateLifetime(ttlMs);
  if (!(vault instanceof NativeSessionHandles)) throw new TypeError('A trusted native session vault is required');
  const sessionId = await agent.newSession({cwd, timeoutMs});
  return {continuity:'NATIVE_HANDLE', handle:vault.issue({scope, sessionId, supportsLoad:true, ttlMs})};
}

export async function loadScopedNativeSession({agent, vault, scope, handle, cwd, timeoutMs}) {
  // Resolve before contacting the host. A mismatched scope must never trigger session/load.
  const sessionId = vault.resolve(handle, scope);
  if (agent?.session?.agentCapabilities?.loadSession !== true) throw new Error('Native session loading is unsupported');
  await agent.loadSession(sessionId, {cwd, timeoutMs});
  return {continuity:'NATIVE_HANDLE'};
}
