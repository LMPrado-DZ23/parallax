// The runtime owns the shared privacy patterns.
// @ts-expect-error The vendored JavaScript module has no TypeScript declarations.
import { maskSensitive } from '../../integrations/agents-runtime/src/privacy.js'

/** Validate the JSON Schema subset supported by the mission runtime before consent. */
export function assertMissionOutputSchema(schema: unknown): void {
  const active = new Set<object>()
  function visit(value: unknown, depth: number): void {
    if (depth > 32 || !value || typeof value !== 'object' || Array.isArray(value) || active.has(value)) {
      throw new TypeError('Invalid output_schema object or depth')
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) throw new TypeError('Invalid output_schema object')
    const s = value as Record<string, unknown>
    if (Object.keys(s).some(k => !['type', 'required', 'properties', 'items', 'enum'].includes(k))
        || !['object', 'array', 'string', 'number', 'integer', 'boolean'].includes(String(s.type))
        || typeof s.type !== 'string') throw new TypeError('Unsupported output_schema type or keyword')
    if (s.enum !== undefined) {
      const compatible = (v: unknown) => s.type === 'string' ? typeof v === 'string'
        : s.type === 'boolean' ? typeof v === 'boolean'
        : s.type === 'integer' ? Number.isInteger(v)
        : s.type === 'number' && typeof v === 'number' && Number.isFinite(v)
      if (!Array.isArray(s.enum) || !s.enum.length || s.enum.some(v => !compatible(v))) {
        throw new TypeError('Invalid output_schema enum')
      }
    }
    active.add(value)
    try {
      if (s.type === 'object') {
        if (s.items !== undefined) throw new TypeError('Invalid output_schema items')
        const props = s.properties
        if (props !== undefined && (!props || typeof props !== 'object' || Array.isArray(props)
          || ![Object.prototype, null].includes(Object.getPrototypeOf(props)))) throw new TypeError('Invalid output_schema properties')
        const entries = Object.entries(props ?? {})
        const keys = new Set(entries.map(([key]) => key))
        if (s.required !== undefined && (!Array.isArray(s.required) || s.required.some(k => typeof k !== 'string' || !keys.has(k))
          || new Set(s.required).size !== s.required.length)) throw new TypeError('Invalid output_schema required')
        for (const [, child] of entries) visit(child, depth + 1)
      } else {
        if (s.required !== undefined || s.properties !== undefined) throw new TypeError('Invalid output_schema object keywords')
        if (s.type === 'array') visit(s.items, depth + 1)
        else if (s.items !== undefined) throw new TypeError('Invalid output_schema items')
      }
    } finally { active.delete(value) }
  }
  visit(schema, 0)
  const serialized = JSON.stringify(schema)
  if (Buffer.byteLength(serialized, 'utf8') > 16_384) throw new TypeError('output_schema exceeds 16 KiB')
  // The mission route uses automatic privacy policy for every authorized target.
  if (maskSensitive(serialized, {pii: true}).text !== serialized) {
    throw new TypeError('output_schema contains sensitive data')
  }
}
