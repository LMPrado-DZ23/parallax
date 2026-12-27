import type { ProviderConfig } from './types'

/** Codex Desktop has no renderer bridge contract yet. ChatGPT providers are inference routes only. */
export function codexInferenceProviders(providers: ProviderConfig[], query = ''): ProviderConfig[] {
  const search = query.trim().toLocaleLowerCase()
  return providers.filter((provider) =>
    (provider.kind === 'chatgpt' || provider.kind === 'openai') &&
    (!search || provider.name.toLocaleLowerCase().includes(search) || provider.kind.includes(search)))
}

export type CodexTarget = { configured: boolean; diagnostic: string }

export function findCodexTarget(items: unknown[]): CodexTarget | undefined {
  const matches = items.filter((item): item is Record<string, unknown> =>
    !!item && typeof item === 'object' && (item as Record<string, unknown>).id === 'codex')
  if (matches.length !== 1) return undefined
  const item = matches[0]
  if (item.connected !== false || typeof item.configured !== 'boolean' || typeof item.diagnostic !== 'string') return undefined
  return { configured: item.configured, diagnostic: item.diagnostic }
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
  return { target, outcome: cancelled ? 'cancelled' as const :
    accepted && target?.configured === false ? 'confirmed' as const : 'uncertain' as const }
}
