import { useId, useRef, useState, type ReactNode } from 'react'
import { PanelLeftOpen } from 'lucide-react'
import { useStore } from '../store'

type Section = 'missions' | 'runtime'
const sections: readonly Section[] = ['missions', 'runtime']

/** Resolve the navigation keys used by the horizontal workspace tabs. */
export function workspaceTabForKey(key: string, current: Section): Section | null {
  if (key === 'Home') return sections[0]
  if (key === 'End') return sections[sections.length - 1]
  if (key === 'ArrowRight' || key === 'ArrowLeft') {
    const offset = key === 'ArrowRight' ? 1 : -1
    return sections[(sections.indexOf(current) + offset + sections.length) % sections.length]
  }
  return null
}

/** Keep each workspace mounted after first use so switching sections preserves drafts. */
export function AgentWorkspace({ missions, runtime }: { missions: ReactNode; runtime: ReactNode }) {
  const sidebarOpen = useStore(s => s.sidebarOpen)
  const toggleSidebar = useStore(s => s.toggleSidebar)
  const [section, setSection] = useState<Section>('missions')
  const [visitedRuntime, setVisitedRuntime] = useState(false)
  const id = useId()
  const tabs = useRef<Partial<Record<Section, HTMLButtonElement | null>>>({})
  const selectSection = (item: Section) => {
    if (item === 'runtime') setVisitedRuntime(true)
    setSection(item)
  }
  return <main className="min-w-0 flex-1 overflow-auto bg-app">
    <div className="flex gap-2 border-b border-line px-4 py-3 md:px-7">
      {!sidebarOpen && <button type="button" className="rounded-md px-2 py-2 text-muted sm:hidden" onClick={toggleSidebar} aria-label="Abrir navegação"><PanelLeftOpen className="size-4" /></button>}
      <div role="tablist" aria-label="Área de agentes" className="flex gap-2">
      {sections.map(item => <button key={item} type="button" role="tab"
        ref={node => { tabs.current[item] = node }} id={`${id}-tab-${item}`}
        aria-controls={`${id}-panel-${item}`} aria-selected={section === item} tabIndex={section === item ? 0 : -1}
        className={`rounded-md px-3 py-2 text-sm ${section === item ? 'bg-hover text-fg' : 'text-muted hover:bg-hover'}`}
        onClick={() => selectSection(item)}
        onKeyDown={event => {
          const next = workspaceTabForKey(event.key, item)
          if (!next) return
          event.preventDefault()
          selectSection(next)
          tabs.current[next]?.focus()
        }}>
        {item === 'missions' ? 'Projetos e missões' : 'Ferramentas e auditoria'}
      </button>)}
      </div>
    </div>
    <div role="tabpanel" id={`${id}-panel-missions`} aria-labelledby={`${id}-tab-missions`} hidden={section !== 'missions'} tabIndex={0}>{missions}</div>
    <div role="tabpanel" id={`${id}-panel-runtime`} aria-labelledby={`${id}-tab-runtime`} hidden={section !== 'runtime'} tabIndex={0}>{visitedRuntime && runtime}</div>
  </main>
}
