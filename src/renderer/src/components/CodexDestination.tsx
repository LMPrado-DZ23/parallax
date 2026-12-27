import { useEffect, useState } from 'react'
import { codexInferenceProviders, findCodexTarget, restoreCodexDesktop, type CodexTarget } from '../lib/codexDestination'
import { bridge, runtime } from '../lib/platform'
import { useStore } from '../store'
import { Button } from './ui'

export function CodexDestination() {
  const providers = useStore((s) => s.providers)
  const openSettings = useStore((s) => s.openSettings)
  const [showDetails, setShowDetails] = useState(false)
  const [providerQuery, setProviderQuery] = useState('')
  const api = runtime === 'desktop' ? bridge?.providerBridge : undefined
  const [target, setTarget] = useState<CodexTarget>()
  const [loading, setLoading] = useState(false)
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!api) return
    let active = true
    setLoading(true)
    setTarget(undefined)
    void api.desktopTargets().then(
      items => { if (active) setTarget(findCodexTarget(items)) },
      () => { if (active) setNotice('Falha ao consultar o destino.') },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, revision])
  async function restore() {
    if (!api || !target?.configured || loading) return
    setLoading(true)
    const result = await restoreCodexDesktop(api)
    setTarget(result.outcome === 'uncertain' ? undefined : result.target)
    setNotice(result.outcome === 'confirmed' ? 'Configuração restaurada.' : result.outcome === 'cancelled'
      ? 'Operação cancelada.' : 'Resultado não confirmado. Atualize o estado antes de tentar novamente.')
    setLoading(false)
  }
  const inferenceProviders = codexInferenceProviders(providers)
  const visibleProviders = codexInferenceProviders(providers, providerQuery)

  return (
    <section className="rounded-xl border border-line bg-surface p-4" aria-label="Destino Codex Desktop">
      <h2 className="text-sm font-semibold">Codex Desktop</h2>
      <p className="mt-1 text-xs text-muted">Aplicativo desktop Â· execuÃ§Ã£o por adaptador autorizado</p>
      <p className="mt-3 text-sm" role="status">{!api ? 'Requer o aplicativo desktop Parallax' : loading ? 'Consultando ou atualizando…' : target ? target.configured ? 'Perfil legado configurado · conexão não verificada' : 'Integração desktop indisponível' : 'Estado não confirmado'}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled title="A ponte do Codex Desktop ainda nÃ£o estÃ¡ disponÃ­vel.">
          Conectar Codex Desktop
        </Button>
        {target?.configured && <Button size="sm" variant="secondary" disabled={!api || loading} onClick={() => void restore()}>Restaurar perfil legado</Button>}
        <Button size="sm" variant="ghost" disabled={!api || loading} onClick={() => { setNotice(''); setRevision(n => n + 1) }}>Atualizar estado</Button>
        <Button size="sm" variant="ghost" aria-expanded={showDetails} onClick={() => setShowDetails((value) => !value)}>
          {showDetails ? 'Ocultar detalhes' : 'Ver detalhes'}
        </Button>
      </div>
      {notice && <p className="mt-2 text-xs text-muted" role="status">{notice}</p>}
      {showDetails && (
        <div className="mt-3 space-y-2 text-xs text-muted">
          <p>O estado de instalação e login do Codex Desktop ainda não pode ser consultado por esta versão.</p>
          <p>Os provedores OpenAI e ChatGPT abaixo são rotas de inferência independentes do aplicativo desktop.</p>
          {inferenceProviders.length > 0 && (
            <label className="block space-y-1">
              <span>Buscar provedor de inferência</span>
              <input type="search" value={providerQuery} onChange={event => setProviderQuery(event.target.value)}
                className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" placeholder="Nome ou tipo" />
            </label>
          )}
          {inferenceProviders.length > 0 && visibleProviders.length === 0 && (
            <p role="status">Nenhum provedor corresponde à busca.</p>
          )}
          {visibleProviders.map((provider) => (
            <Button key={provider.id} size="sm" variant="secondary" onClick={() => openSettings('providers', provider.id)}>
              Configurar {provider.name}
            </Button>
          ))}
          {inferenceProviders.length === 0 && (
            <Button size="sm" variant="secondary" onClick={() => openSettings('providers')}>Abrir provedores</Button>
          )}
        </div>
      )}
    </section>
  )
}
