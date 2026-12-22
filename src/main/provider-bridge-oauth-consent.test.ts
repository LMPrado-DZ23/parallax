import { describe, expect, it, vi } from 'vitest'
import { runProviderBridgeOAuthModeChange, runProviderBridgeOAuthModeIpc } from './provider-bridge-oauth-consent'

describe('provider bridge OAuth CLI consent', () => {
  it('does not enable CLI credential access when native confirmation is cancelled', async () => {
    const setCredentialMode = vi.fn(async () => ({ ok: true as const }))
    const windowContents = {}
    const result = await runProviderBridgeOAuthModeChange('Codex / ChatGPT', 'cli-consented', {
      sender: windowContents,
      trustedWindowContents: windowContents,
      showNativeConfirmation: async () => false,
      setCredentialMode,
    })

    expect(result).toEqual({ ok: true, cancelled: true })
    expect(setCredentialMode).not.toHaveBeenCalled()
  })

  it('changes to the CLI source only after native confirmation', async () => {
    const setCredentialMode = vi.fn(async () => ({ ok: true as const, auth: { connected: true } }))
    const windowContents = {}
    const result = await runProviderBridgeOAuthModeChange('Codex / ChatGPT', 'cli-consented', {
      sender: windowContents,
      trustedWindowContents: windowContents,
      showNativeConfirmation: async () => true,
      setCredentialMode,
    })

    expect(setCredentialMode).toHaveBeenCalledWith('Codex / ChatGPT', 'cli-consented')
    expect(result).toEqual({ ok: true, auth: { connected: true } })
  })

  it('revokes CLI access without asking for additional consent', async () => {
    const showNativeConfirmation = vi.fn(async () => false)
    const setCredentialMode = vi.fn(async () => ({ ok: true as const, auth: { credential_mode: 'parallax' } }))
    const result = await runProviderBridgeOAuthModeChange('Codex / ChatGPT', 'parallax', {
      sender: {},
      trustedWindowContents: null,
      showNativeConfirmation,
      setCredentialMode,
    })

    expect(showNativeConfirmation).not.toHaveBeenCalled()
    expect(setCredentialMode).toHaveBeenCalledWith('Codex / ChatGPT', 'parallax')
    expect(result).toEqual({ ok: true, auth: { credential_mode: 'parallax' } })
  })

  it('rejects a renderer that is not the trusted Parallax window before showing or applying consent', async () => {
    const showNativeConfirmation = vi.fn(async () => true)
    const setCredentialMode = vi.fn(async () => ({ ok: true as const }))

    await expect(runProviderBridgeOAuthModeChange('Codex / ChatGPT', 'cli-consented', {
      sender: {},
      trustedWindowContents: {},
      showNativeConfirmation,
      setCredentialMode,
    })).rejects.toThrow('trusted Parallax window')

    expect(showNativeConfirmation).not.toHaveBeenCalled()
    expect(setCredentialMode).not.toHaveBeenCalled()
  })

  it('binds the production IPC sender to the live trusted window before native CLI-session consent', async () => {
    const windowContents = {}
    const window = { webContents: windowContents, isDestroyed: () => false }
    const showNativeConfirmation = vi.fn(async () => true)
    const setCredentialMode = vi.fn(async () => ({ ok: true as const, auth: { credential_mode: 'cli-consented' } }))
    const result = await runProviderBridgeOAuthModeIpc({ sender: windowContents }, 'Codex / ChatGPT', 'cli-consented', {
      getTrustedWindow: () => window,
      showNativeConfirmation: async (_window, providerName) => {
        expect(providerName).toBe('Codex / ChatGPT')
        return showNativeConfirmation()
      },
      setCredentialMode,
    })

    expect(showNativeConfirmation).toHaveBeenCalledOnce()
    expect(setCredentialMode).toHaveBeenCalledWith('Codex / ChatGPT', 'cli-consented')
    expect(result).toEqual({ ok: true, auth: { credential_mode: 'cli-consented' } })
  })

  it('keeps production IPC cancellation before credential-mode mutation', async () => {
    const windowContents = {}
    const setCredentialMode = vi.fn(async () => ({ ok: true as const }))
    const result = await runProviderBridgeOAuthModeIpc({ sender: windowContents }, 'Codex / ChatGPT', 'cli-consented', {
      getTrustedWindow: () => ({ webContents: windowContents, isDestroyed: () => false }),
      showNativeConfirmation: async () => false,
      setCredentialMode,
    })

    expect(result).toEqual({ ok: true, cancelled: true })
    expect(setCredentialMode).not.toHaveBeenCalled()
  })

  it('rejects a non-window sender and a destroyed trusted window before the production consent callback', async () => {
    const liveContents = {}
    const showNativeConfirmation = vi.fn(async () => true)
    const setCredentialMode = vi.fn(async () => ({ ok: true as const }))
    const deps = {
      getTrustedWindow: () => ({ webContents: liveContents, isDestroyed: () => false }),
      showNativeConfirmation,
      setCredentialMode,
    }
    await expect(runProviderBridgeOAuthModeIpc({ sender: {} }, 'Codex / ChatGPT', 'cli-consented', deps))
      .rejects.toThrow('trusted Parallax window')
    expect(showNativeConfirmation).not.toHaveBeenCalled()
    expect(setCredentialMode).not.toHaveBeenCalled()

    const destroyedDeps = {
      ...deps,
      getTrustedWindow: () => ({ webContents: liveContents, isDestroyed: () => true }),
    }
    await expect(runProviderBridgeOAuthModeIpc({ sender: liveContents }, 'Codex / ChatGPT', 'cli-consented', destroyedDeps))
      .rejects.toThrow('trusted Parallax window')
    expect(showNativeConfirmation).not.toHaveBeenCalled()
    expect(setCredentialMode).not.toHaveBeenCalled()
  })
})
