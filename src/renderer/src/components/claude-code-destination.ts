export type ClaudeCodeTarget = {
  id: 'claude_code'
  installed: boolean | null
  connected: boolean
  gateway_running: boolean
}

export function findClaudeCodeTarget(targets: unknown[]): ClaudeCodeTarget | undefined {
  return targets.find((target): target is ClaudeCodeTarget => {
    if (!target || typeof target !== 'object') return false
    const item = target as Record<string, unknown>
    return item.id === 'claude_code' && (typeof item.installed === 'boolean' || item.installed === null)
      && typeof item.connected === 'boolean' && typeof item.gateway_running === 'boolean'
  })
}

export function claudeCodeTargetLabel(target: ClaudeCodeTarget | undefined): string {
  if (!target) return 'Estado não disponível'
  if (target.connected) return `Perfil configurado · gateway ${target.gateway_running ? 'ativo' : 'parado'}`
  if (target.installed === true) return 'CLI instalada · perfil não conectado'
  if (target.installed === false) return 'CLI não encontrada no PATH'
  return 'Instalação não detectada'
}
