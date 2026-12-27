export type ClaudeDesktopTarget = {
  id: 'claude_desktop'
  installed: boolean | null
  connected: boolean
  gateway_running: boolean
  restart_required?: boolean
  mode?: 'bridge' | 'original' | 'external'
}

export function findClaudeDesktopTarget(items: unknown[]): ClaudeDesktopTarget | undefined {
  const matches = items.filter((item): item is Record<string, unknown> =>
    !!item && typeof item === 'object' && (item as Record<string, unknown>).id === 'claude_desktop')
  if (matches.length !== 1) return undefined
  const item = matches[0]
  if ((item.installed !== null && typeof item.installed !== 'boolean') ||
    typeof item.connected !== 'boolean' || typeof item.gateway_running !== 'boolean' ||
    (item.restart_required !== undefined && typeof item.restart_required !== 'boolean') ||
    (item.mode !== undefined && item.mode !== 'bridge' && item.mode !== 'original' && item.mode !== 'external')) return undefined
  return { id: 'claude_desktop', installed: item.installed, connected: item.connected,
    gateway_running: item.gateway_running, restart_required: item.restart_required as boolean | undefined,
    mode: item.mode as ClaudeDesktopTarget['mode'] }
}

export function claudeDesktopLabel(target?: ClaudeDesktopTarget): string {
  if (!target) return 'Estado não confirmado'
  if (target.mode === 'external') return 'Gateway externo configurado'
  if (target.connected) return target.gateway_running ? 'Conectado ao gateway' : 'Configurado · gateway parado'
  if (target.installed === null) return 'Instalação não confirmada'
  return target.installed ? 'Desconectado' : 'Não instalado'
}

export interface ClaudeDesktopApi {
  desktopTargets(): Promise<unknown[]>
  connectDesktopTarget(id: 'claude_desktop'): Promise<{ ok: boolean; canceled?: boolean }>
  disconnectDesktopTarget(id: 'claude_desktop'): Promise<{ ok: boolean; canceled?: boolean }>
  activateDesktopTarget(id: 'claude_desktop', mode: 'bridge' | 'original'): Promise<{ ok: boolean; canceled?: boolean; error?: string; message?: string }>
}

async function readTarget(api: ClaudeDesktopApi): Promise<ClaudeDesktopTarget | undefined> {
  try { return findClaudeDesktopTarget(await api.desktopTargets()) } catch { return undefined }
}

function isExternalTransition(before?: ClaudeDesktopTarget, after?: ClaudeDesktopTarget): boolean {
  return before?.mode === 'bridge' && before.connected === true &&
    after?.mode === 'external' && after.connected === false
}

/** Always re-read after a write, including rejected acknowledgements. Never replay it. */
export async function changeClaudeDesktop(api: ClaudeDesktopApi, action: 'connect' | 'disconnect') {
  const before = action === 'disconnect' ? await readTarget(api) : undefined
  let outcome: 'accepted' | 'cancelled' | 'uncertain' = 'uncertain'
  try {
    const result = await (action === 'connect' ? api.connectDesktopTarget('claude_desktop') : api.disconnectDesktopTarget('claude_desktop'))
    if (result.ok) outcome = 'accepted'
    else if (result.canceled) outcome = 'cancelled'
  } catch { /* A write may have committed before its acknowledgement failed. */ }
  let target: ClaudeDesktopTarget | undefined
  try { target = findClaudeDesktopTarget(await api.desktopTargets()) } catch { /* State remains unknown. */ }
  const matches = !!target && target.connected === (action === 'connect') &&
    target.mode === (action === 'connect' ? 'bridge' : 'original')
  return { target, outcome: outcome === 'cancelled' ? 'cancelled' as const :
    outcome === 'accepted' && action === 'disconnect' && isExternalTransition(before, target) ? 'external-observed' as const :
    outcome === 'accepted' && matches ? 'confirmed' as const : 'uncertain' as const }
}

/** Activation can change the profile and restart the client. Reconcile without replaying it. */
export async function activateClaudeDesktop(api: ClaudeDesktopApi, mode: 'bridge' | 'original') {
  const before = mode === 'original' ? await readTarget(api) : undefined
  let accepted = false
  let cancelled = false
  let error: string | undefined
  try {
    const result = await api.activateDesktopTarget('claude_desktop', mode)
    accepted = result.ok === true
    cancelled = result.canceled === true
    error = result.error
  } catch { /* The activation may have started before the acknowledgement failed. */ }
  let target: ClaudeDesktopTarget | undefined
  try { target = findClaudeDesktopTarget(await api.desktopTargets()) } catch { /* State remains unknown. */ }
  const matches = !!target && target.mode === mode && target.connected === (mode === 'bridge')
  return { target, error, outcome: cancelled ? 'cancelled' as const :
    accepted && mode === 'original' && isExternalTransition(before, target) ? 'external-observed' as const :
    accepted && matches ? 'confirmed' as const : 'uncertain' as const }
}
