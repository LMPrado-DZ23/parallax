import { useState, type ReactNode } from 'react'
import { PanelLeftOpen } from 'lucide-react'
import { useStore } from '../store'

type Section = 'missions' | 'runtime'

/** Keep each workspace mounted after first use so switching sections preserves drafts. */
export function AgentWorkspace({ missions, runtime }: { missions: ReactNode; runtime: ReactNode }) {
  const sidebarOpen = useStore(s => s.sidebarOpen)
  const toggleSidebar = useStore(s => s.toggleSidebar)
  const [section, setSection] = useState<Section>('missions')
  const [visitedRuntime, setVisitedRuntime] = useState(false)
  return <main className="min-w-0 flex-1 overflow-auto bg-app">
    <nav aria-label="Área de agentes" className="flex gap-2 border-b border-line px-4 py-3 md:px-7">
      {!sidebarOpen && <button type="button" className="rounded-md px-2 py-2 text-muted sm:hidden" onClick={toggleSidebar} aria-label="Abrir navegação"><PanelLeftOpen className="size-4" /></button>}
      {(['missions', 'runtime'] as const).map(item => <button key={item} type="button"
        aria-current={section === item ? 'page' : undefined}
        className={`rounded-md px-3 py-2 text-sm ${section === item ? 'bg-hover text-fg' : 'text-muted hover:bg-hover'}`}
        onClick={() => { if (item === 'runtime') setVisitedRuntime(true); setSection(item) }}>
        {item === 'missions' ? 'Projetos e missões' : 'Ferramentas e auditoria'}
      </button>)}
    </nav>
    <div hidden={section !== 'missions'}>{missions}</div>
    {visitedRuntime && <div hidden={section !== 'runtime'}>{runtime}</div>}
  </main>
}
