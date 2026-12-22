export type ProviderBridgeOAuthCredentialMode = 'parallax' | 'cli-consented'

export type ProviderBridgeOAuthModeResult = { ok: true; cancelled: true } | { ok: true; cancelled?: false; auth?: unknown } | { ok: false; error: string }

export type ProviderBridgeOAuthIpcWindow = { isDestroyed(): boolean; webContents: unknown }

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
