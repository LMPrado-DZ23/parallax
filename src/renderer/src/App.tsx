import { useEffect, useState } from 'react'
import { AgentRuntimePanel, type RuntimeOperation, type RuntimeTool, type RuntimeWorkspace } from './components/AgentRuntimePanel'
import { ChatGPTWelcome } from './components/ChatGPTWelcome'
import { CompareDialog } from './components/CompareDialog'
import { NewCompareDialog } from './components/NewCompareDialog'
import { SettingsDialog } from './components/settings/SettingsDialog'
import { Sidebar, suggestGroupModels } from './components/Sidebar'
import { Logo } from './components/ui'
import { Workspace } from './components/Workspace'
import { startDemo } from './lib/engine'
import { useStore } from './store'

const params = new URLSearchParams(window.location.search)

function useTheme() {
  const theme = useStore((s) => s.settings.theme)
  useEffect(() => {
    const forced = params.get('theme')
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const mode = forced === 'dark' || forced === 'light' ? forced : theme
      const dark = mode === 'dark' || (mode === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const state = useStore.getState()
      const key = event.key.toLowerCase()
      if (key === 'n' && !event.shiftKey) {
        event.preventDefault()
        state.createSession({ kind: 'chat', placement: 'replace' })
      } else if (key === 'n' && event.shiftKey && state.settings.features.groupChat) {
        event.preventDefault()
        state.createSession({ kind: 'group', models: suggestGroupModels(state), placement: 'replace' })
      } else if (key === 'b') {
        event.preventDefault()
        state.toggleSidebar()
      } else if (key === ',') {
        event.preventDefault()
        if (state.settingsOpen) state.closeSettings()
        else state.openSettings()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

let demoStarted = false

/**
 * A CLI installed while Parallax is open shows up on its own: detection runs
 * again when the window regains focus (the main process caches it for 60 s).
 */
function useCliRescan(hydrated: boolean) {
  useEffect(() => {
    if (!hydrated) return
    const onFocus = () => void useStore.getState().scanCliAgents()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [hydrated])
}

export default function App() {
  const hydrated = useStore((s) => s.hydrated)
  const [view, setView] = useState<'chat' | 'agents'>('chat')
  const [runtimeConnected, setRuntimeConnected] = useState(false)
  const [runtimeWorkspace, setRuntimeWorkspace] = useState<RuntimeWorkspace | null>(null)
  const [runtimeTools, setRuntimeTools] = useState<RuntimeTool[]>([])
  const [runtimeOperation, setRuntimeOperation] = useState<RuntimeOperation | null>(null)
  const [runtimeResult, setRuntimeResult] = useState<unknown>()
  const [runtimeError, setRuntimeError] = useState<string | null>(null)
  useTheme()
  useShortcuts()
  useCliRescan(hydrated)

  useEffect(() => {
    if (!hydrated) return
    let active = true
    const refreshRuntime = async () => {
      const api = window.parallax?.agentRuntime
      if (!api) {
        if (active) setRuntimeConnected(false)
        return
      }
      try {
        const status = await api.status()
        const tools = status.connected ? await api.tools() : []
        if (!active) return
        setRuntimeConnected(status.connected)
        setRuntimeWorkspace(status.workspace)
        setRuntimeTools(tools)
      } catch (error) {
        if (!active) return
        setRuntimeConnected(false)
        setRuntimeError(error instanceof Error ? error.message : 'O runtime de agentes não respondeu.')
      }
    }
    void refreshRuntime()
    return () => { active = false }
  }, [hydrated])

  const selectRuntimeWorkspace = async () => {
    const api = window.parallax?.agentRuntime
    if (!api || runtimeOperation) return
    setRuntimeError(null)
    try {
      const workspace = await api.selectWorkspace()
      if (!workspace) return
      setRuntimeWorkspace(workspace)
      setRuntimeTools(await api.tools())
      setRuntimeResult(undefined)
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'Não foi possível autorizar esse workspace.')
    }
  }

  const callRuntimeTool = async (name: string, args: Record<string, unknown>) => {
    const api = window.parallax?.agentRuntime
    if (!api || !runtimeWorkspace || runtimeOperation) return
    const operation = { id: `${Date.now()}`, label: name }
    setRuntimeOperation(operation)
    setRuntimeError(null)
    setRuntimeResult(undefined)
    try {
      const result = await api.callTool(name, args)
      if (result.ok) setRuntimeResult(result.value)
      else setRuntimeError(result.error.message)
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : 'A ferramenta não concluiu a operação.')
    } finally {
      setRuntimeOperation(null)
    }
  }

  // ?demo=compare or ?demo=group opens a ready-made demo (used for screenshots and the web version).
  useEffect(() => {
    if (!hydrated || demoStarted) return
    const demo = params.get('demo')
    if (demo === 'compare' || demo === 'group') {
      demoStarted = true
      if (params.has('nosidebar') && useStore.getState().sidebarOpen) useStore.getState().toggleSidebar()
      startDemo(demo)
    }
  }, [hydrated])

  if (!hydrated) {
    return (
      <div className="flex h-full items-center justify-center">
        <Logo className="size-12 animate-pulse" />
      </div>
    )
  }

  return (
    <div className="flex h-full">
      <Sidebar onOpenAgents={() => setView('agents')} agentsActive={view === 'agents'} />
      {view === 'agents' ? (
        <main className="min-w-0 flex-1 overflow-auto bg-app">
          <AgentRuntimePanel
            connected={runtimeConnected}
            workspace={runtimeWorkspace}
            tools={runtimeTools}
            operation={runtimeOperation}
            result={runtimeResult}
            error={runtimeError}
            onSelectWorkspace={() => void selectRuntimeWorkspace()}
            onCallTool={(name, args) => void callRuntimeTool(name, args)}
          />
        </main>
      ) : <Workspace />}
      <SettingsDialog />
      <CompareDialog />
      <NewCompareDialog />
      <ChatGPTWelcome />
    </div>
  )
}
