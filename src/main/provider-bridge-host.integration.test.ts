import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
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
  it.skipIf(!python)('analyzes supplied findings in the actual local sidecar', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-findings-'))
    const host = createProviderBridgeHost({userData, integrationDir:path.resolve('integrations/provider-bridge'), pythonExecutable:python!, requestTimeoutMs:90_000})
    try {
      const finding = {severity:'high',file:'src/example.ts',line:3,evidence:'Observed issue'}
      expect(await host.call('review_analyze',[finding,finding])).toMatchObject({ok:true,result:{total:1,findings:[{line_status:'unchecked'}]}})
    } finally { await host.shutdown(); await rm(userData,{recursive:true,force:true}) }
  }, 120_000)
  it.skipIf(!python)('synthesizes conflicting reviews in the actual local sidecar without inference', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-review-integration-'))
    const host = createProviderBridgeHost({userData, integrationDir:path.resolve('integrations/provider-bridge'), pythonExecutable:python!, requestTimeoutMs:90_000})
    try {
      const result=await host.call('review_synthesize',[
        {reviewer:'executor-audit',verdict:'approve'},
        {reviewer:'independent-audit',verdict:'reject'},
      ])
      expect(result).toMatchObject({ok:true,result:{decision:'divergent',auto_merge:false}})
    } finally {
      await host.shutdown()
      await rm(userData,{recursive:true,force:true})
    }
  }, 240_000)
  const packagedExe = process.env.PARALLAX_PROVIDER_BRIDGE_TEST_EXE
    ? path.resolve(process.env.PARALLAX_PROVIDER_BRIDGE_TEST_EXE)
    : path.resolve('integrations/provider-bridge/dist/ParallaxProviderBridge.exe')
  it.skipIf(!python)('persists opt-in task results across a sidecar restart', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-results-integration-'))
    const open = () => createProviderBridgeHost({userData, integrationDir:path.resolve('integrations/provider-bridge'), pythonExecutable:python!, requestTimeoutMs: 90_000})
    let host = open()
    try {
      expect(await host.call('results_save', 'mission-test', 'Parallax', 'local result')).toMatchObject({ok:false,error:'disabled'})
      expect(await host.call('results_set_enabled', true)).toMatchObject({ok:true,enabled:true})
      const saved = await host.call('results_save', 'mission-test', 'Parallax', 'local result') as {ok:boolean;result:{id:string}}
      expect(saved.ok).toBe(true)
      await host.shutdown()
      host = open()
      expect(await host.call('results_read', saved.result.id)).toMatchObject({ok:true,result:{content:'local result'}})
      expect(await host.call('results_delete', saved.result.id)).toMatchObject({ok:true})
    } finally {
      await host.shutdown()
      await rm(userData, {recursive:true,force:true})
    }
  }, 240_000)
  it.skipIf(!python)('starts the actual local Python service with isolated storage and returns catalog/state', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-provider-bridge-'))
    const host = createProviderBridgeHost({
      userData,
      integrationDir: path.resolve('integrations/provider-bridge'),
      pythonExecutable: python!,
      requestTimeoutMs: 90_000,
    })
    try {
      const state = await host.call('state') as { providers: unknown[]; active_model: string }
      expect(state.providers).toEqual([])
      expect(state.active_model).toBe('')
      const catalog = await host.call('catalog') as { catalog: unknown[] }
      expect(Array.isArray(catalog.catalog)).toBe(true)
      const gatewayMetrics=await host.call('get_metrics') as {ok:boolean;running:boolean;requests:number;errors:number;avg_ms:number;uptime_s:number}
      expect(gatewayMetrics.ok).toBe(true)
      expect(await host.call('routing_set', true, 3)).toMatchObject({ok:true,policy:{allow_fallback:true,max_attempts:3}})
      expect(await host.call('routing_status')).toMatchObject({ok:true,policy:{allow_fallback:true,max_attempts:3}})
      expect(await host.call('results_set_enabled', true)).toMatchObject({ok:true,enabled:true})
      expect(await host.call('results_status')).toMatchObject({ok:true,enabled:true})
      expect(typeof gatewayMetrics.running).toBe('boolean')
      expect(Number.isSafeInteger(gatewayMetrics.requests)).toBe(true)
      const destinations = await host.desktopTargets() as { ok:boolean; targets:Array<Record<string,unknown>> }
      expect(destinations.ok).toBe(true)
      expect(destinations.targets.map(target=>target.id).sort()).toEqual(['claude_code','claude_desktop','codex'])
      expect(destinations.targets.every(target=>typeof target.connected==='boolean' && typeof target.gateway_running==='boolean')).toBe(true)
      expect(JSON.stringify(destinations)).not.toContain(userData)
      const oauthProfile = await host.call('add_oauth_provider', 'codex') as { ok: boolean; name: string }
      expect(oauthProfile.ok).toBe(true)
      expect(await host.call('oauth_refresh', oauthProfile.name)).toEqual({
        ok: true, needs_login: true, source: 'codex',
      })
      const settings = await host.call('get_settings') as { ok: boolean; settings: { close_to_tray: boolean } }
      expect(settings.ok).toBe(true)
      const updatedSettings = await host.call('set_setting', 'close_to_tray', true) as { ok: boolean; settings: { close_to_tray: boolean } }
      expect(updatedSettings.settings.close_to_tray).toBe(true)
      const resetSettings = await host.call('set_setting', 'close_to_tray', false) as { ok: boolean; settings: { close_to_tray: boolean } }
      expect(resetSettings.settings.close_to_tray).toBe(false)

      const providerName = `Parallax Local Integration ${randomUUID()}`
      const received: Array<{ authorization?: string; model?: string; content?: string; messages?: Array<{ role?: string; content?: string }> }> = []
      let providerAdded = false
      const upstream = createServer((request, response) => {
        if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
          response.writeHead(404).end()
          return
        }
        const chunks: Buffer[] = []
        request.on('data', (chunk: Buffer) => chunks.push(chunk))
        request.on('end', () => {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            model?: string
            messages?: Array<{ role?: string; content?: string }>
          }
          received.push({
            authorization: request.headers.authorization,
            model: payload.model,
            content: payload.messages?.[0]?.content,
            messages: payload.messages,
          })
          response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
            id: 'local-fixture',
            model: payload.model,
            choices: [{ message: { role: 'assistant', content: 'resposta-local-verificada' } }],
            usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
          }))
        })
      })
      try {
        upstream.listen(0, '127.0.0.1')
        await once(upstream, 'listening')
        const address = upstream.address()
        if (!address || typeof address === 'string') throw new Error('Local fixture server did not bind a TCP port.')
        const endpoint = await host.startProxy()
        const denied = await fetch(`${endpoint.baseUrl}/models`)
        expect(denied.status).toBe(401)
        const allowed = await fetch(`${endpoint.baseUrl}/models`, { headers: { authorization: host.proxyCredential() } })
        expect(allowed.status).toBe(200)

        const added = await host.call('add_provider', {
          name: providerName,
          base_url: `http://127.0.0.1:${address.port}/v1`,
          api_key: 'parallax-local-test-key',
          models_raw: 'deterministic-model|Deterministic local model',
          auth: { kind: 'api_key' },
          protocol: 'chat',
        }) as { ok: boolean }
        providerAdded = added.ok === true
        expect(added.ok).toBe(true)
        const completion = await host.completeChat({
          providerName,
          modelId: 'deterministic-model',
          protocol: 'chat',
          messages: [{ role: 'user', content: 'responda ao fixture local' }],
          options: { timeoutMs: 60_000 },
        })
        expect(completion.content).toBe('resposta-local-verificada')
        expect(completion.usage).toEqual({ prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 })
        expect(received).toEqual([{
          authorization: 'Bearer parallax-local-test-key',
          model: 'deterministic-model',
          content: 'responda ao fixture local',
          messages: [{ role: 'user', content: 'responda ao fixture local' }],
        }])
        const responsesCompletion = await host.completeChat({
          providerName,
          modelId: 'deterministic-model',
          protocol: 'responses',
          messages: [
            { role: 'system', content: 'instrução de sistema' },
            { role: 'developer', content: 'instrução de desenvolvedor' },
            { role: 'user', content: 'pergunta de teste' },
          ],
          options: { timeoutMs: 60_000 },
        })
        expect(responsesCompletion.content).toBe('resposta-local-verificada')
        expect(received[1]?.messages).toEqual([
          { role: 'system', content: 'instrução de sistema\ninstrução de desenvolvedor' },
          { role: 'user', content: 'pergunta de teste' },
        ])
      } finally {
        try {
          if (providerAdded) {
            const removed = await host.call('remove_provider', providerName) as { ok: boolean }
            expect(removed.ok).toBe(true)
          }
        } finally {
          if (upstream.listening) {
            await new Promise<void>((resolve, reject) => upstream.close((error) => error ? reject(error) : resolve()))
          }
        }
      }
      await host.stopProxy()
      const stopped = await host.call('get_settings') as { running: boolean }
      expect(stopped.running).toBe(false)
    } finally {
      await host.shutdown()
      await rm(userData, { recursive: true, force: true })
    }
  }, 240_000)

  it.skipIf(!existsSync(packagedExe))('starts the built Windows sidecar without a system Python installation', async () => {
    const userData = await mkdtemp(path.join(os.tmpdir(), 'parallax-provider-bridge-exe-'))
    const host = createProviderBridgeHost({
      userData,
      integrationDir: path.dirname(packagedExe),
      pythonExecutable: packagedExe,
      pythonArgs: [],
      // A packaged Windows executable may unpack on first launch under suite load.
      // Keep the production default unchanged; bound this integration test separately.
      requestTimeoutMs: 90_000,
    })
    try {
      const state = await host.call('state') as { providers: unknown[]; active_model: string }
      expect(state.providers).toEqual([])
      expect(state.active_model).toBe('')
      const catalog = await host.call('catalog') as { ok: boolean; catalog: Array<{id:string;label:string;kind:string;source?:string;base_url?:string;protocol?:string}> }
      expect(catalog.ok).toBe(true)
      expect(catalog.catalog.length).toBeGreaterThan(0)
      const oauthCatalog = catalog.catalog.filter(entry => entry.kind === 'oauth')
      expect(oauthCatalog.map(entry => entry.source).sort()).toEqual(['claude','cloudflare','codex','copilot','gcloud','gemini','huggingface'])
      expect(oauthCatalog.find(entry => entry.source === 'huggingface')?.base_url).toBe('https://router.huggingface.co/v1')
      const genericOauthName = `Cloudflare OAuth ${randomUUID()}`
      const genericOauth = await host.call('add_provider', {
        name: genericOauthName,
        base_url: 'https://api.cloudflare.test/accounts/example/ai/v1',
        api_key: '',
        models_raw: 'synthetic-model|Synthetic model',
        auth: { kind: 'oauth', source: 'cloudflare' },
        protocol: 'chat',
      }) as { ok: boolean }
      expect(genericOauth.ok).toBe(true)
      const genericOauthDetail = await host.call('provider_detail', genericOauthName) as { auth: { kind:string;source:string;credential_mode:string }; has_key:boolean; has_cookie:boolean }
      expect(genericOauthDetail.auth).toEqual({ kind: 'oauth', source: 'cloudflare', credential_mode: 'parallax' })
      expect(genericOauthDetail.has_key).toBe(false)
      expect(genericOauthDetail.has_cookie).toBe(false)
      expect((await host.call('remove_provider', genericOauthName) as {ok:boolean}).ok).toBe(true)
      const desktopSettings = await host.call('get_settings') as { ok: boolean; settings: { close_to_tray: boolean } }
      expect(desktopSettings.ok).toBe(true)
      const setDesktopSettings = await host.call('set_setting', 'close_to_tray', true) as { ok: boolean; settings: { close_to_tray: boolean } }
      expect(setDesktopSettings.settings.close_to_tray).toBe(true)
      const resetDesktopSettings = await host.call('set_setting', 'close_to_tray', false) as { ok: boolean; settings: { close_to_tray: boolean } }
      expect(resetDesktopSettings.settings.close_to_tray).toBe(false)
      const added = await host.call('add_oauth_provider', 'codex') as { ok: boolean; name: string }
      expect(added.ok).toBe(true)
      const original = await host.call('provider_detail', added.name) as { ok: boolean; base_url: string; protocol: string; models_raw: string; auth: { kind: string; source: string; credential_mode: string }; api_key?: string }
      expect(original.ok).toBe(true)
      expect(original.api_key).toBeUndefined()
      const originalModel = original.models_raw.split(/\r?\n/, 1)[0].split('|', 1)[0]
      await host.call('set_active_model', `${added.name}/${originalModel}`)
      const renamed = 'Codex Parallax Edit Proof'
      const edited = await host.call('update_provider', added.name, {
        name: renamed,
        base_url: original.base_url,
        api_key: '',
        models_raw: `${original.models_raw}\nparallax-edit-proof|Parallax edit proof`,
        protocol: original.protocol,
      }) as { ok: boolean; name: string }
      expect(edited).toEqual({ ok: true, name: renamed })
      const stateAfterEdit = await host.call('state') as { active_model: string }
      expect(stateAfterEdit.active_model).toBe(`${renamed}/${originalModel}`)
      const updated = await host.call('provider_detail', renamed) as { models_raw: string; auth: { kind: string; source: string; credential_mode: string }; api_key?: string }
      expect(updated.models_raw).toContain('parallax-edit-proof|Parallax edit proof')
      expect(updated.auth).toEqual({ kind: 'oauth', source: 'codex', credential_mode: 'parallax' })
      expect(updated.api_key).toBeUndefined()
      expect(await host.call('oauth_refresh', renamed)).toEqual({
        ok: true, needs_login: true, source: 'codex',
      })
      const endpoint = await host.startProxy()
      const denied = await fetch(`${endpoint.baseUrl}/models`)
      expect(denied.status).toBe(401)
      const allowed = await fetch(`${endpoint.baseUrl}/models`, { headers: { authorization: host.proxyCredential() } })
      expect(allowed.status).toBe(200)
      await host.stopProxy()
      const stopped = await host.call('get_settings') as { running: boolean }
      expect(stopped.running).toBe(false)
    } finally {
      await host.shutdown()
      await rm(userData, { recursive: true, force: true })
    }
  }, 180_000)
})
