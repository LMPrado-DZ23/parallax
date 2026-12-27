import { useEffect, useRef, useState } from 'react'
import { bridge, runtime } from '../lib/platform'
import { Button } from './ui'
import { activateClaudeDesktop, changeClaudeDesktop, claudeDesktopLabel, findClaudeDesktopTarget, type ClaudeDesktopTarget } from './claude-desktop-destination'

export function ClaudeDesktopDestination() {
  const api = runtime === 'desktop' ? bridge?.providerBridge : undefined
  const [target, setTarget] = useState<ClaudeDesktopTarget>()
  const [loading, setLoading] = useState(false)
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const operation = useRef(false)

  useEffect(() => {
    if (!api) return
    let active = true
    setLoading(true)
    setFailed(false)
    setTarget(undefined)
    void api.desktopTargets().then(
      (items) => { if (active) setTarget(findClaudeDesktopTarget(items)) },
      () => { if (active) setFailed(true) },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, revision])

  async function change(action: 'connect' | 'disconnect') {
    if (!api || !target || loading || operation.current) return
    operation.current = true
    setLoading(true)
    setNotice('')
    const result = await changeClaudeDesktop(api, action)
    setTarget(result.outcome === 'uncertain' ? undefined : result.target)
    setNotice(result.outcome === 'external-observed' ? 'Gateway externo detectado após desconectar. Confira o perfil no Claude Desktop.' : result.outcome === 'cancelled' ? 'Operação cancelada.' : result.outcome === 'uncertain'
      ? 'Resultado não confirmado. Atualize o estado antes de tentar novamente.' : 'Estado atualizado.')
    setLoading(false)
    operation.current = false
  }

  async function activate(mode: 'bridge' | 'original') {
    if (!api || !target || loading || operation.current) return
    operation.current = true
    setLoading(true)
    setNotice('')
    const result = await activateClaudeDesktop(api, mode)
    setTarget(result.outcome === 'uncertain' ? undefined : result.target)
    setNotice(result.outcome === 'external-observed' ? 'Gateway externo detectado após a troca. Confira o perfil e a primeira chamada no Claude Desktop.' : result.outcome === 'cancelled' ? 'Operação cancelada.' : result.outcome === 'uncertain'
      ? `${result.error || 'Resultado não confirmado.'} Atualize o estado antes de tentar novamente.`
      : 'Modo configurado. Confirme a primeira chamada no aplicativo de destino.')
    setLoading(false)
    operation.current = false
  }

  return (
    <article className="rounded-lg border border-line px-4 py-3" aria-label="Destino Claude Desktop">
      <h3 className="text-sm font-medium">Claude Desktop</h3>
      <p className="mt-2 text-xs text-muted">Perfil local do aplicativo · gateway compatível</p>
      <p className="mt-2 text-xs text-muted" role="status">{!api ? 'Requer o aplicativo desktop Parallax' : loading ? 'Consultando ou atualizando…' : failed ? 'Falha ao consultar o destino.' : claudeDesktopLabel(target)}</p>
      {target?.restart_required && <p className="mt-1 text-xs text-muted">Reinicie o aplicativo de destino para carregar a configuração.</p>}
      {notice && <p className="mt-2 text-xs text-muted" role="status">{notice}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {target?.connected
          ? <Button size="sm" variant="secondary" disabled={loading || !api} onClick={() => void change('disconnect')}>Desconectar e restaurar</Button>
          : <Button size="sm" variant="secondary" disabled={loading || !api || target?.installed !== true} onClick={() => void change('connect')}>Conectar</Button>}
        <Button size="sm" variant="ghost" disabled={!api || loading} onClick={() => { setNotice(''); setRevision((n) => n + 1) }}>Atualizar estado</Button>
        <Button size="sm" variant="secondary" disabled={!api || loading || target?.installed !== true} onClick={() => void activate('bridge')}>Ativar gateway e abrir</Button>
        <Button size="sm" variant="secondary" disabled={!api || loading || target?.installed !== true} onClick={() => void activate('original')}>Restaurar perfil anterior e abrir</Button>
      </div>
      <p className="mt-2 text-xs text-muted">A alteração do perfil exige confirmação no diálogo do Parallax.</p>
    </article>
  )
}
