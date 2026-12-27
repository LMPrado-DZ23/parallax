import { useEffect, useState } from 'react'
import { codexInferenceProviders, findCodexTarget, restoreCodexDesktop, type CodexTarget } from '../lib/codexDestination'
import { bridge, runtime } from '../lib/platform'
import { useStore } from '../store'
import { Button } from './ui'

export function CodexDestination() {
  const providers = useStore(s => s.providers)
  const openSettings = useStore(s => s.openSettings)
  const api = runtime === 'desktop' ? bridge?.providerBridge : undefined
  const [target, setTarget] = useState<CodexTarget>()
  const [loading, setLoading] = useState(false)
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const [showDetails, setShowDetails] = useState(false)
  const [providerQuery, setProviderQuery] = useState('')

  useEffect(() => {
    if (!api) return
    let active = true
    setLoading(true)
    setTarget(undefined)
    void api.desktopTargets().then(items => {
      if (!active) return
      const found = findCodexTarget(items)
      setTarget(found)
      if (!found) setNotice('O serviço não retornou um estado reconhecido. Atualize para tentar novamente.')
    }, () => {
      if (active) setNotice('Falha ao consultar o destino. Verifique o serviço local e atualize o estado.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, revision])

  async function restore() {
    if (!api || !target?.configured || loading) return
    setLoading(true)
    setNotice('')
    const result = await restoreCodexDesktop(api)
    setTarget(result.outcome === 'uncertain' ? undefined : result.target)
    setNotice(result.outcome === 'confirmed' ? 'Configuração original restaurada.' : result.outcome === 'cancelled'
      ? 'Operação cancelada.' : 'Resultado não confirmado. Atualize o estado antes de tentar novamente.')
    setLoading(false)
  }

  const inferenceProviders = codexInferenceProviders(providers)
  const visibleProviders = codexInferenceProviders(providers, providerQuery)
  const status = !api ? 'Requer o aplicativo desktop Parallax' : loading ? 'Consultando ou atualizando…' :
    !target ? 'Estado não confirmado' : target.configured ? 'Perfil legado configurado · conexão não verificada' :
    'Integração desktop indisponível'

  return (
    <section className="rounded-xl border border-line bg-surface p-4" aria-label="Destino Codex Desktop">
      <h2 className="text-sm font-semibold">Codex Desktop</h2>
      <p className="mt-1 text-xs text-muted">Aplicativo desktop · adaptador não verificado</p>
      <p className="mt-3 text-sm" role="status">{status}</p>
      {target && <p className="mt-1 text-xs text-muted">
        Instalação {target.installed === true ? 'detectada' : target.installed === false ? 'não detectada' : 'não determinada'}
        {' · '}Perfil local {target.profileFound === true ? 'encontrado' : target.profileFound === false ? 'não encontrado' : 'não determinado'}
      </p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled title="O contrato do Codex Desktop ainda não foi verificado.">
          Conectar Codex Desktop
        </Button>
        {target?.configured && <Button size="sm" variant="secondary" disabled={!api || loading} onClick={() => void restore()}>Restaurar perfil legado</Button>}
        <Button size="sm" variant="ghost" disabled={!api || loading} onClick={() => { setNotice(''); setRevision(n => n + 1) }}>Atualizar estado</Button>
        <Button size="sm" variant="ghost" aria-expanded={showDetails} onClick={() => setShowDetails(value => !value)}>
          {showDetails ? 'Ocultar detalhes' : 'Ver detalhes'}
        </Button>
      </div>
      {notice && <p className="mt-2 text-xs text-muted" role="status">{notice}</p>}
      {showDetails && <div className="mt-3 space-y-2 text-xs text-muted">
        <p>{target?.diagnostic || 'O serviço local precisa informar o estado do destino.'}</p>
        <p>A restauração altera o perfil local legado e exige confirmação no diálogo do Parallax. A conexão Desktop permanece indisponível até a verificação do contrato.</p>
        <p>OpenAI e ChatGPT abaixo são rotas de inferência independentes do aplicativo desktop.</p>
        {inferenceProviders.length > 0 && <label className="block space-y-1">
          <span>Buscar provedor de inferência</span>
          <input type="search" value={providerQuery} onChange={event => setProviderQuery(event.target.value)}
            className="w-full rounded border border-line bg-bg px-2 py-1.5 text-fg" placeholder="Nome ou tipo" />
        </label>}
        {inferenceProviders.length > 0 && visibleProviders.length === 0 && <p role="status">Nenhum provedor corresponde à busca.</p>}
        {visibleProviders.map(provider => <Button key={provider.id} size="sm" variant="secondary" onClick={() => openSettings('providers', provider.id)}>
          Configurar {provider.name}
        </Button>)}
        {inferenceProviders.length === 0 && <Button size="sm" variant="secondary" onClick={() => openSettings('providers')}>Abrir provedores</Button>}
      </div>}
    </section>
  )
}
