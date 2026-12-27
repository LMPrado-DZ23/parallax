import { useState } from 'react'
import { codexDestinationState, codexInferenceProviders } from '../lib/codexDestination'
import { useStore } from '../store'
import { Button } from './ui'

export function CodexDestination() {
  const providers = useStore((s) => s.providers)
  const openSettings = useStore((s) => s.openSettings)
  const [showDetails, setShowDetails] = useState(false)
  const state = codexDestinationState()
  const inferenceProviders = codexInferenceProviders(providers)

  return (
    <section className="rounded-xl border border-line bg-surface p-4" aria-label="Destino Codex Desktop">
      <h2 className="text-sm font-semibold">Codex Desktop</h2>
      <p className="mt-1 text-xs text-muted">Aplicativo desktop · execução por adaptador autorizado</p>
      <p className="mt-3 text-sm" role="status">{state.label}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!state.canConnect} title="A ponte do Codex Desktop ainda não está disponível.">
          Conectar Codex Desktop
        </Button>
        <Button size="sm" variant="ghost" aria-expanded={showDetails} onClick={() => setShowDetails((value) => !value)}>
          {showDetails ? 'Ocultar detalhes' : 'Ver detalhes'}
        </Button>
      </div>
      {showDetails && (
        <div className="mt-3 space-y-2 text-xs text-muted">
          <p>O estado de instalação e login do Codex Desktop ainda não pode ser consultado por esta versão.</p>
          <p>Os provedores OpenAI e ChatGPT abaixo são rotas de inferência independentes do aplicativo desktop.</p>
          {inferenceProviders.map((provider) => (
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
