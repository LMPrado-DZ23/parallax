import { describe, expect, it } from 'vitest'
import { hasVisibleBridgeCatalogSelection, searchBridgeCatalog } from './ProviderBridgePanel'

const entries = [
  { id: 'gemini', label: 'Google Gemini', kind: 'oauth', source: 'gemini', description: 'Sessão Google' },
  { id: 'codex', label: 'OpenAI Codex', kind: 'oauth', source: 'codex', description: 'Sessão OpenAI' },
]

describe('searchBridgeCatalog', () => {
  it('matches label, description, and source without case sensitivity', () => {
    expect(searchBridgeCatalog(entries, '  GOOGLE  ').map((entry) => entry.id)).toEqual(['gemini'])
    expect(searchBridgeCatalog(entries, 'openai').map((entry) => entry.id)).toEqual(['codex'])
    expect(searchBridgeCatalog(entries, 'gemini').map((entry) => entry.id)).toEqual(['gemini'])
  })

  it('returns all entries for a blank query and none for an unmatched query', () => {
    expect(searchBridgeCatalog(entries, '  ')).toEqual(entries)
    expect(searchBridgeCatalog(entries, 'no-such-provider')).toEqual([])
  })

  it('requires the selected source to remain in the filtered results', () => {
    expect(hasVisibleBridgeCatalogSelection(entries, 'openai', 'codex')).toBe(true)
    expect(hasVisibleBridgeCatalogSelection(entries, 'google', 'codex')).toBe(false)
    expect(hasVisibleBridgeCatalogSelection(entries, 'no-match', 'codex')).toBe(false)
    expect(hasVisibleBridgeCatalogSelection(entries, '', '')).toBe(false)
  })
})
