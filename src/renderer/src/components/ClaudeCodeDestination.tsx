import { useEffect, useState } from 'react'
import { bridge, runtime } from '../lib/platform'
import { useStore } from '../store'
import { Button } from './ui'
import { changeClaudeCode, claudeCodeTargetLabel, findClaudeCodeTarget, type ClaudeCodeTarget } from './claude-code-destination'

export function ClaudeCodeDestination() {
  const openSettings = useStore((state) => state.openSettings)
  const [target, setTarget] = useState<ClaudeCodeTarget>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const api = runtime === 'desktop' ? bridge?.providerBridge : undefined

  useEffect(() => {
    if (!api) return
    let active = true
    setLoading(true)
    setFailed(false)
    setTarget(undefined)
    void api.desktopTargets().then(
      (targets) => { if (active) setTarget(findClaudeCodeTarget(targets)) },
      () => { if (active) { setTarget(undefined); setFailed(true) } },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, revision])

  async function change(action: 'connect' | 'disconnect') {
    if (!api || !target || loading) return
    setLoading(true)
    setNotice('')
    const result = await changeClaudeCode(api, action)
    setTarget(result.outcome === 'uncertain' ? undefined : result.target)
    setNotice(result.outcome === 'cancelled' ? 'Operação cancelada.' : result.outcome === 'uncertain'
      ? 'Resultado não confirmado. Atualize o estado antes de tentar novamente.' : 'Estado atualizado.')
    setLoading(false)
  }

  return (
    <article className="rounded-lg border border-line px-4 py-3" aria-label="Destino Claude Code">
      <h3 className="text-sm font-medium">Claude Code</h3>
      <p className="mt-2 text-xs text-muted">Cliente de código · CLI local e gateway compatível</p>
      <p className="mt-2 text-xs text-muted" role="status">
        {!api ? 'Disponível no aplicativo desktop' : loading ? 'Consultando estado…' : failed ? 'Falha ao consultar o destino' : claudeCodeTargetLabel(target)}
      </p>
      {notice && <p className="mt-2 text-xs text-muted" role="status">{notice}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {target?.connected
          ? <Button size="sm" variant="secondary" disabled={!api || loading} onClick={() => void change('disconnect')}>Desconectar e restaurar</Button>
          : <Button size="sm" variant="secondary" disabled={!api || loading || target?.installed !== true} onClick={() => void change('connect')}>Conectar</Button>}
        <Button size="sm" variant="ghost" onClick={() => openSettings('providers')}>Configurar provedores</Button>
        <Button size="sm" variant="ghost" disabled={!api || loading} onClick={() => { setNotice(''); setRevision((value) => value + 1) }}>Atualizar estado</Button>
      </div>
    </article>
  )
}
