export interface CliDiscoveryCatalogEntry {
  id: string
  desktop_id?: string
  /** Explicit exception where no cached generic desktop scan currently supplies a version. */
  version_source?: 'unavailable'
  aliases: readonly string[]
  label: string
  category: string
}

export const CLI_DISCOVERY_CATALOG: readonly CliDiscoveryCatalogEntry[]
