// Re-export: the implementation lives in shared so the renderer can redact too.
export { createRedactingEmitter, createSecretStream, redactSecrets, sanitizeExternal } from '../shared/redact'
