export type ProviderBridgeOAuthCredentialMode = 'parallax' | 'cli-consented'

export type ProviderBridgeOAuthModeResult = { ok: true; cancelled: true } | { ok: true; cancelled?: false; auth?: unknown } | { ok: false; error: string }

export type ProviderBridgeOAuthIpcWindow = { isDestroyed(): boolean; webContents: unknown }

/** Require native consent before allowing a CLI credential file to be changed. */
export async function runProviderBridgeCliWritebackIpc<TWindow extends ProviderBridgeOAuthIpcWindow>(
  sender: unknown, args: unknown, deps: {
    getTrustedWindow: () => TWindow | null
    confirm: (window: TWindow, provider: string) => Promise<boolean>
    setWriteback: (provider: string, enabled: boolean) => Promise<unknown>
  },
): Promise<unknown> {
  if (!Array.isArray(args) || args.length !== 2 || typeof args[0] !== 'string' || !args[0].trim()
      || args[0].length > 100 || typeof args[1] !== 'boolean') throw new Error('Configuração OAuth CLI inválida.')
  const [provider, enabled] = args as [string, boolean]
  const window = deps.getTrustedWindow()
  if (!window || window.isDestroyed() || sender !== window.webContents) throw new Error('Janela não autorizada.')
  if (enabled && !(await deps.confirm(window, provider))) return {ok: false, cancelled: true}
  if (deps.getTrustedWindow() !== window || window.isDestroyed() || sender !== window.webContents) throw new Error('Janela não autorizada.')
  return deps.setWriteback(provider, enabled)
}

export async function runProviderBridgeOAuthModeChange(
  providerName: string,
  mode: ProviderBridgeOAuthCredentialMode,
  deps: {
    sender: unknown
    trustedWindowContents: unknown | null
    showNativeConfirmation: (providerName: string) => Promise<boolean>
    setCredentialMode: (providerName: string, mode: ProviderBridgeOAuthCredentialMode) => Promise<ProviderBridgeOAuthModeResult>
  },
): Promise<ProviderBridgeOAuthModeResult> {
  if (mode === 'cli-consented') {
    if (!deps.trustedWindowContents || deps.sender !== deps.trustedWindowContents) {
      throw new Error('A trusted Parallax window is required to authorize a CLI session.')
    }
    if (!(await deps.showNativeConfirmation(providerName))) return { ok: true, cancelled: true }
  }
  return deps.setCredentialMode(providerName, mode)
}

/** Production IPC adapter: bind the Electron sender and the current trusted window before consent. */
export async function runProviderBridgeOAuthModeIpc<TWindow extends ProviderBridgeOAuthIpcWindow>(
  event: { sender: unknown },
  providerName: string,
  mode: ProviderBridgeOAuthCredentialMode,
  deps: {
    getTrustedWindow: () => TWindow | null
    showNativeConfirmation: (window: TWindow, providerName: string) => Promise<boolean>
    setCredentialMode: (providerName: string, mode: ProviderBridgeOAuthCredentialMode) => Promise<ProviderBridgeOAuthModeResult>
  },
): Promise<ProviderBridgeOAuthModeResult> {
  const window = deps.getTrustedWindow()
  const trustedWindowContents = window && !window.isDestroyed() ? window.webContents : null
  return runProviderBridgeOAuthModeChange(providerName, mode, {
    sender: event.sender,
    trustedWindowContents,
    showNativeConfirmation: name => {
      if (!window || window.isDestroyed()) throw new Error('A trusted Parallax window is required to authorize a CLI session.')
      return deps.showNativeConfirmation(window, name)
    },
    setCredentialMode: deps.setCredentialMode,
  })
}
