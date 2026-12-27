export type ClaudeDesktopTarget = {
  id: 'claude_desktop'
  installed: boolean | null
  connected: boolean
  gateway_running: boolean
  restart_required?: boolean
}

export function findClaudeDesktopTarget(items: unknown[]): ClaudeDesktopTarget | undefined {
  const matches = items.filter((item): item is Record<string, unknown> =>
    !!item && typeof item === 'object' && (item as Record<string, unknown>).id === 'claude_desktop')
  if (matches.length !== 1) return undefined
  const item = matches[0]
  if ((item.installed !== null && typeof item.installed !== 'boolean') ||
    typeof item.connected !== 'boolean' || typeof item.gateway_running !== 'boolean' ||
    (item.restart_required !== undefined && typeof item.restart_required !== 'boolean')) return undefined
  return { id: 'claude_desktop', installed: item.installed, connected: item.connected,
    gateway_running: item.gateway_running, restart_required: item.restart_required as boolean | undefined }
}

export function claudeDesktopLabel(target?: ClaudeDesktopTarget): string {
  if (!target) return 'Estado não confirmado'
  if (target.connected) return target.gateway_running ? 'Conectado ao gateway' : 'Configurado · gateway parado'
  if (target.installed === null) return 'Instalação não confirmada'
  return target.installed ? 'Desconectado' : 'Não instalado'
}

export interface ClaudeDesktopApi {
  desktopTargets(): Promise<unknown[]>
  connectDesktopTarget(id: 'claude_desktop'): Promise<{ ok: boolean; canceled?: boolean }>
  disconnectDesktopTarget(id: 'claude_desktop'): Promise<{ ok: boolean; canceled?: boolean }>
}

/** Always re-read after a write, including rejected acknowledgements. Never replay it. */
export async function changeClaudeDesktop(api: ClaudeDesktopApi, action: 'connect' | 'disconnect') {
  let outcome: 'accepted' | 'cancelled' | 'uncertain' = 'uncertain'
  try {
    const result = await (action === 'connect' ? api.connectDesktopTarget('claude_desktop') : api.disconnectDesktopTarget('claude_desktop'))
    if (result.ok) outcome = 'accepted'
    else if (result.canceled) outcome = 'cancelled'
  } catch { /* A write may have committed before its acknowledgement failed. */ }
  let target: ClaudeDesktopTarget | undefined
  try { target = findClaudeDesktopTarget(await api.desktopTargets()) } catch { /* State remains unknown. */ }
  const matches = !!target && target.connected === (action === 'connect')
  return { target, outcome: outcome === 'cancelled' ? 'cancelled' as const :
    outcome === 'accepted' && matches ? 'confirmed' as const : 'uncertain' as const }
}
