import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createProviderBridgeHost } from './provider-bridge-host'

function pythonWithBridgeDeps(): string | null {
  try {
    const command = process.platform === 'win32' ? 'where.exe' : 'which'
    const candidates = execFileSync(command, ['python'], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean)
    const python = candidates.find(candidate => path.isAbsolute(candidate))
    if (!python) return null
    const deps = spawnSync(python, ['-c', 'import flask, httpx'], { stdio: 'ignore' })
    return deps.status === 0 ? python : null
  } catch {
    return null
  }
}

describe('Provider Bridge sidecar integration', () => {
  const python = pythonWithBridgeDeps()
  const packagedExe = process.env.PARALLAX_PROVIDER_BRIDGE_TEST_EXE
    ? path.resolve(process.env.PARALLAX_PROVIDER_BRIDGE_TEST_EXE)
    : path.resolve('integrations/provider-bridge/dist/ParallaxProviderBridge.exe')
  it.skipIf(!python)('starts the actual local Python service with isolated storage and returns catalog/state', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-provider-bridge-'))
    const host = createProviderBridgeHost({
      userData,
      integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: python!,
    })
    try {
      const state = await host.call('state') as { providers: unknown[]; active_model: string }
      expect(state.providers).toEqual([])
      expect(state.active_model).toBe('')
      const catalog = await host.call('catalog') as { catalog: unknown[] }
      expect(Array.isArray(catalog.catalog)).toBe(true)
      const endpoint = await host.startProxy()
      const denied = await fetch(`${endpoint.baseUrl}/models`)
      expect(denied.status).toBe(401)
      const allowed = await fetch(`${endpoint.baseUrl}/models`, { headers: { authorization: host.proxyCredential() } })
      expect(allowed.status).toBe(200)
    } finally {
      await host.shutdown()
      await rm(userData, { recursive: true, force: true })
    }
  })

  it.skipIf(!existsSync(packagedExe))('starts the built Windows sidecar without a system Python installation', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-provider-bridge-exe-'))
    const host = createProviderBridgeHost({
      userData,
      integrationDir: path.dirname(packagedExe),
      pythonExecutable: packagedExe,
      pythonArgs: [],
    })
    try {
      const state = await host.call('state') as { providers: unknown[]; active_model: string }
      expect(state.providers).toEqual([])
      expect(state.active_model).toBe('')
      const catalog = await host.call('catalog') as { ok: boolean; catalog: unknown[] }
      expect(catalog.ok).toBe(true)
      expect(catalog.catalog.length).toBeGreaterThan(0)
      const endpoint = await host.startProxy()
      const denied = await fetch(`${endpoint.baseUrl}/models`)
      expect(denied.status).toBe(401)
      const allowed = await fetch(`${endpoint.baseUrl}/models`, { headers: { authorization: host.proxyCredential() } })
      expect(allowed.status).toBe(200)
    } finally {
      await host.shutdown()
      await rm(userData, { recursive: true, force: true })
    }
  })
})
