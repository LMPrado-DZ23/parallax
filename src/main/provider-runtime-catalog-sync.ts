/** Refresh the agent registry from the authoritative bridge after a catalog mutation. */
export async function syncProviderRuntimeCatalog(options: {
  readState(): Promise<unknown>
  replace(profiles: unknown[]): unknown
}): Promise<void> {
  try {
    const state = await options.readState()
    if (!state || typeof state !== 'object' || !Array.isArray((state as { providers?: unknown }).providers)) {
      throw new Error('Invalid provider catalog state')
    }
    options.replace((state as { providers: unknown[] }).providers)
  } catch (error) {
    // A mutation may have revoked credentials or removed models. Fail closed.
    options.replace([])
    throw error
  }
}
