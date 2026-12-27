import type { ProviderConfig } from './types'

/** Desktop configuration is separate from OpenAI and ChatGPT inference routes. */
export function codexInferenceProviders(providers: ProviderConfig[], query = ''): ProviderConfig[] {
  const search = query.trim().toLocaleLowerCase()
  return providers.filter(provider =>
    (provider.kind === 'chatgpt' || provider.kind === 'openai') &&
    (!search || provider.name.toLocaleLowerCase().includes(search) || provider.kind.includes(search)))
}

export type CodexTarget = {
  configured: boolean
  diagnostic: string
  installed: boolean | undefined
  profileFound: boolean | undefined
}

export function findCodexTarget(items: unknown[]): CodexTarget | undefined {
  const matches = items.filter((item): item is Record<string, unknown> =>
    !!item && typeof item === 'object' && (item as Record<string, unknown>).id === 'codex')
  if (matches.length !== 1) return undefined
  const item = matches[0]
  // The service deliberately reports connected=false until desktop support is verified.
  if (item.connected !== false || typeof item.configured !== 'boolean' || typeof item.diagnostic !== 'string') return undefined
  return {
    configured: item.configured,
    diagnostic: item.diagnostic,
    installed: typeof item.installed === 'boolean' ? item.installed : undefined,
    profileFound: typeof item.profile_found === 'boolean' ? item.profile_found : undefined,
  }
}

export interface CodexDesktopApi {
  desktopTargets(): Promise<unknown[]>
  disconnectDesktopTarget(id: 'codex'): Promise<{ ok: boolean; canceled?: boolean }>
}

export async function restoreCodexDesktop(api: CodexDesktopApi) {
  let accepted = false
  let cancelled = false
  try {
    const result = await api.disconnectDesktopTarget('codex')
    accepted = result.ok
    cancelled = result.canceled === true
  } catch { /* The write may have committed before its acknowledgement failed. */ }
  let target: CodexTarget | undefined
  try { target = findCodexTarget(await api.desktopTargets()) } catch { /* State remains unknown. */ }
  return { target, outcome: cancelled && target?.configured === true ? 'cancelled' as const :
    accepted && !cancelled && target?.configured === false ? 'confirmed' as const : 'uncertain' as const }
}
