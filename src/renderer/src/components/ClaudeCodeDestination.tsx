import { useEffect, useState } from 'react'
import { bridge, runtime } from '../lib/platform'
import { useStore } from '../store'
import { Button } from './ui'
import { claudeCodeTargetLabel, findClaudeCodeTarget, type ClaudeCodeTarget } from './claude-code-destination'

export function ClaudeCodeDestination() {
  const openSettings = useStore((state) => state.openSettings)
  const [target, setTarget] = useState<ClaudeCodeTarget>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const api = runtime === 'desktop' ? bridge?.providerBridge : undefined

  useEffect(() => {
    if (!api) return
    let active = true
    setLoading(true)
    setFailed(false)
    void api.desktopTargets().then(
      (targets) => { if (active) setTarget(findClaudeCodeTarget(targets)) },
      () => { if (active) { setTarget(undefined); setFailed(true) } },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, revision])

  return (
    <article className="rounded-lg border border-line px-4 py-3" aria-label="Destino Claude Code">
      <h3 className="text-sm font-medium">Claude Code</h3>
      <p className="mt-2 text-xs text-muted">Cliente de código · CLI local e gateway compatível</p>
      <p className="mt-2 text-xs text-muted" role="status">
        {!api ? 'Disponível no aplicativo desktop' : loading ? 'Consultando estado…' : failed ? 'Falha ao consultar o destino' : claudeCodeTargetLabel(target)}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => openSettings('providers')}>Configurar destino</Button>
        <Button size="sm" variant="ghost" disabled={!api || loading} onClick={() => setRevision((value) => value + 1)}>Atualizar estado</Button>
      </div>
    </article>
  )
}
