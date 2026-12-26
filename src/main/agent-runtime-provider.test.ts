import { describe, expect, it, vi } from 'vitest'
import { createAgentRuntimeProvider } from './agent-runtime-provider'

const profiles = [
  {name: 'Codex / ChatGPT', auth_type: 'oauth', protocol: 'responses', auth: {connected: true}, models: [{id: 'codex-main', label: 'Codex'}]},
  {name: 'DeepSeek API', auth_type: 'api_key', auth: {kind: 'api_key', has_key: true}, models: [{id: 'deepseek-v4-pro'}]},
  {name: 'Missing key', auth_type: 'api_key', auth: {kind: 'api_key', has_key: false}, models: [{id: 'private-model'}]},
  {name: 'Disconnected OAuth', auth_type: 'oauth', auth: {connected: false}, models: [{id: 'not-connected'}]},
  {name: 'Expired OAuth', auth_type: 'oauth', protocol: 'responses', auth: {connected: true, expired: true}, models: [{id: 'expired-model'}]},
  {name: 'Unsupported protocol', auth_type: 'oauth', protocol: 'vendor-private', auth: {connected: true}, models: [{id: 'unsupported-model'}]},
  {name: 'Cookie profile', auth_type: 'cookie', auth: {has_cookie: true}, models: [{id: 'cookie-model'}]},
]

describe('Parallax agent runtime provider adapter', () => {
  it('maps connected OAuth and API profiles to safe targets without copying credential data', async () => {
    const complete = vi.fn(async ({providerName, modelId}) => ({content: `${providerName}/${modelId}`, usage: {input_tokens: 2}}))
    const adapter = createAgentRuntimeProvider(profiles, complete)

    expect(adapter.rotation).toHaveLength(2)
    expect(adapter.rotation[0]).toMatch(/^bridge_codex_chatgpt_[a-f0-9]{10}:codex-main$/)
    expect(adapter.rotation[1]).toMatch(/^bridge_deepseek_api_[a-f0-9]{10}:deepseek-v4-pro$/)
    expect(JSON.stringify(adapter.registry)).not.toContain('synthetic-test-secret')
    expect(JSON.stringify(adapter.registry)).not.toContain('synthetic-test-token')
    expect(Object.values(adapter.registry).filter((entry: any) => entry.tier === 'mixed' && entry.enabled)).toHaveLength(2)
    expect(Object.values(adapter.registry).filter((entry: any) => !entry.enabled)).toHaveLength(5)

    const target = adapter.parseTarget(adapter.rotation[0])
    const result = await adapter.call(target, [{role: 'user', content: 'review'}], {timeoutMs: 500, signal: new AbortController().signal})
    expect(result.content).toBe('Codex / ChatGPT/codex-main')
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({providerName: 'Codex / ChatGPT', modelId: 'codex-main'}))
  })

  it('keeps static discovery local and returns conservative capabilities', async () => {
    const complete = vi.fn()
    const adapter = createAgentRuntimeProvider(profiles, complete)
    const result = await adapter.discoverModels()

    expect(result).toMatchObject({ok: true, models: expect.arrayContaining([
      expect.objectContaining({id: 'codex-main', label: 'Codex'}),
      expect.objectContaining({id: 'deepseek-v4-pro'}),
    ])})
    expect(complete).not.toHaveBeenCalled()
    expect(adapter.catalogCapabilities()).toMatchObject({text: true, vision: 'unknown', tools: false, streaming: false})
  })

  it('updates the same registry object when bridge profiles change and rejects stale targets', async () => {
    const adapter = createAgentRuntimeProvider(profiles, async () => ({content: 'unexpected'}))
    const registry = adapter.registry
    const oldTarget = adapter.parseTarget(adapter.rotation[0])
    adapter.replaceProfiles([{name: 'Claude', auth_type: 'oauth', auth: {connected: true}, models: [{id: 'claude-sonnet'}]}])

    expect(adapter.registry).toBe(registry)
    expect(Object.keys(adapter.registry)).toHaveLength(1)
    await expect(adapter.call(oldTarget, [])).rejects.toMatchObject({kind: 'configuration_error'})
    expect(adapter.rotation[0]).toMatch(/^bridge_claude_[a-f0-9]{10}:claude-sonnet$/)
  })

  it('preserves the previous complete catalog when replacement validation fails', async () => {
    const adapter = createAgentRuntimeProvider(profiles, async () => ({content: 'ok'}))
    const before = [...adapter.rotation]
    const target = adapter.parseTarget(before[0])
    const tooMany = Array.from({length: 2001}, (_, index) => ({id: `model-${index}`}))
    expect(() => adapter.replaceProfiles([{name:'oversized',auth_type:'api_key',auth:{has_key:true},models:tooMany}])).toThrow(/limit/)
    expect(adapter.rotation).toEqual(before)
    expect((await adapter.call(target, [])).content).toBe('ok')
    expect((await adapter.discoverModels()).models).toHaveLength(profiles.reduce((count, profile) => count + profile.models.length, 0))
  })

  it('passes abort and provider failures through a sanitized provider error', async () => {
    const adapter = createAgentRuntimeProvider(profiles, async () => { throw new Error('token=never-leak') })
    const target = adapter.parseTarget(adapter.rotation[0])
    await expect(adapter.call(target, [])).rejects.toMatchObject({kind: 'provider_error'})
    await expect(adapter.call(target, [], {signal: AbortSignal.abort()})).rejects.toMatchObject({name: 'AbortError'})
  })

  it('preserves caller cancellation while a trusted completion is in flight', async () => {
    const controller = new AbortController()
    const adapter = createAgentRuntimeProvider(profiles, async () => new Promise((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })), { once: true })
    }))
    const target = adapter.parseTarget(adapter.rotation[0])
    const call = adapter.call(target, [], { signal: controller.signal })
    controller.abort()
    await expect(call).rejects.toMatchObject({ name: 'AbortError' })
  })
})
