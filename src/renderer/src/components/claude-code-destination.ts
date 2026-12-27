export type ClaudeCodeTarget = {
  id: 'claude_code'
  installed: boolean | null
  connected: boolean
  gateway_running: boolean
}

export function findClaudeCodeTarget(targets: unknown[]): ClaudeCodeTarget | undefined {
  const matches = targets.filter((target) => !!target && typeof target === 'object' &&
    (target as Record<string, unknown>).id === 'claude_code')
  if (matches.length !== 1) return undefined
  const item = matches[0] as Record<string, unknown>
  if ((typeof item.installed !== 'boolean' && item.installed !== null) ||
    typeof item.connected !== 'boolean' || typeof item.gateway_running !== 'boolean') return undefined
  return { id: 'claude_code', installed: item.installed, connected: item.connected, gateway_running: item.gateway_running }
}

export function claudeCodeTargetLabel(target: ClaudeCodeTarget | undefined): string {
  if (!target) return 'Estado não disponível'
  if (target.connected) return `Perfil configurado · gateway ${target.gateway_running ? 'ativo' : 'parado'}`
  if (target.installed === true) return 'CLI instalada · perfil não conectado'
  if (target.installed === false) return 'CLI não encontrada no PATH'
  return 'Instalação não detectada'
}

export interface ClaudeCodeApi {
  desktopTargets(): Promise<unknown[]>
  connectDesktopTarget(id: 'claude_code'): Promise<{ ok: boolean; canceled?: boolean }>
  disconnectDesktopTarget(id: 'claude_code'): Promise<{ ok: boolean; canceled?: boolean }>
}

/** Re-read after the write even if its acknowledgement was lost. */
export async function changeClaudeCode(api: ClaudeCodeApi, action: 'connect' | 'disconnect') {
  let accepted = false
  let cancelled = false
  try {
    const response = await (action === 'connect' ? api.connectDesktopTarget('claude_code') : api.disconnectDesktopTarget('claude_code'))
    accepted = response.ok === true
    cancelled = response.canceled === true
  } catch { /* The profile may have changed before the acknowledgement failed. */ }
  let target: ClaudeCodeTarget | undefined
  try { target = findClaudeCodeTarget(await api.desktopTargets()) } catch { /* State remains unknown. */ }
  return { target, outcome: cancelled ? 'cancelled' as const :
    accepted && target?.connected === (action === 'connect') ? 'confirmed' as const : 'uncertain' as const }
}
