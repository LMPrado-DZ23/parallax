import { createHash } from 'node:crypto'
import { parseProviderTarget, ProviderError, toProviderError, assertProviderAdapter } from './agent-runtime-entry.js'

export type AgentRuntimeBridgeProfile = {
  name: string
  models?: Array<{ id: string; label?: string }>
  auth_type?: string
  protocol?: string
  auth?: { connected?: boolean; expired?: boolean; has_key?: boolean; status?: string }
}

type Target = { name: string; model: string; enabled?: boolean }
type Completion = (request: {
  providerName: string
  modelId: string
  protocol: string
  messages: unknown[]
  options: Record<string, unknown>
}) => Promise<{ content: string; usage?: unknown; rate_limits?: Record<string, number> }>
type ModelRecord = { provider: string; model: string; label: string; capabilities: Record<string, unknown> }

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,299}$/
const MAX_PROFILES = 200
const MAX_MODELS = 2000

function aliasFor(profileName: string) {
  const slug = profileName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'provider'
  const digest = createHash('sha256').update(profileName).digest('hex').slice(0, 10)
  return `bridge_${slug}_${digest}`
}

function isConnected(profile: AgentRuntimeBridgeProfile) {
  const kind = String(profile.auth_type || 'api_key').toLowerCase()
  if (kind === 'oauth') return profile.auth?.connected === true && profile.auth.expired !== true
  if (kind === 'api_key') return profile.auth?.has_key === true
  return false
}

function staticCapabilities() {
  return {
    source: 'parallax_provider_profile',
    text: true,
    coding: 'unknown',
    reasoning: 'unknown',
    vision: 'unknown',
    tools: false,
    embeddings: false,
    streaming: false,
  }
}

/** Bridge-backed provider port. It contains profile metadata only; credentials stay in ProviderBridgeHost. */
export function createAgentRuntimeProvider(profiles: AgentRuntimeBridgeProfile[], complete: Completion) {
  if (!Array.isArray(profiles) || typeof complete !== 'function') throw new TypeError('provider profiles and a trusted completion callback are required')
  const registry: Record<string, Record<string, unknown>> = {}
  const mappings = new Map<string, { providerName: string; modelId: string; protocol: string }>()
  const records: ModelRecord[] = []
  const rotation: string[] = []

  const replaceProfiles = (nextProfiles: AgentRuntimeBridgeProfile[]) => {
    if (!Array.isArray(nextProfiles) || nextProfiles.length > MAX_PROFILES) throw new TypeError('provider profile catalog is invalid')
    // Validate the complete replacement before changing the live routing registry.
    const nextRegistry: typeof registry = {}
    const nextMappings: typeof mappings = new Map()
    const nextRecords: typeof records = []
    const nextRotation: string[] = []
    const seenProfiles = new Set<string>()
    let totalModels = 0
    for (const profile of nextProfiles) {
      if (!profile || typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 100) continue
      const profileKey = profile.name.toLocaleLowerCase('en-US')
      if (seenProfiles.has(profileKey)) continue
      seenProfiles.add(profileKey)
      const providerName = profile.name
      const name = aliasFor(providerName)
      const protocol = String(profile.protocol || 'chat').toLowerCase()
      const supportedProtocol = ['chat', 'openai', 'responses', 'anthropic'].includes(protocol)
      const connected = supportedProtocol && isConnected(profile)
      const capabilities = staticCapabilities()
      const seenModels = new Set<string>()
      const models = (Array.isArray(profile.models) ? profile.models : []).filter(model => {
        if (!model || typeof model.id !== 'string' || !MODEL_ID.test(model.id) || seenModels.has(model.id)) return false
        seenModels.add(model.id)
        return true
      })
      totalModels += models.length
      if (totalModels > MAX_MODELS) throw new TypeError('provider model catalog exceeds its limit')
      const modelIds = models.map(model => model.id)
      nextRegistry[name] = {
        name,
        // This is a routing marker, not a network endpoint. The trusted callback
        // obtains the actual ephemeral loopback URL from ProviderBridgeHost.
        baseURL: 'bridge://provider-bridge',
        apiKey: '',
        credentialSource: 'parallax-provider-bridge',
        protocol: 'openai',
        location: 'cloud',
        // OAuth may have quota/overage and API prices are provider-specific.
        // Keep all profiles behind the runtime's explicit paid-cost gate.
        tier: 'mixed',
        enabled: connected && models.length > 0,
        configured: connected && models.length > 0,
        defaultModel: modelIds[0] || '',
        models: modelIds,
        capabilities,
      }
      for (const model of models) {
        nextMappings.set(`${name}\0${model.id}`, { providerName, modelId: model.id, protocol })
        nextRecords.push({provider: name, model: model.id, label: model.label || model.id, capabilities})
        if (connected) nextRotation.push(`${name}:${model.id}`)
      }
    }
    for (const key of Object.keys(registry)) delete registry[key]
    Object.assign(registry, nextRegistry)
    mappings.clear()
    for (const [key, value] of nextMappings) mappings.set(key, value)
    records.splice(0, records.length, ...nextRecords)
    rotation.splice(0, rotation.length, ...nextRotation)
  }

  replaceProfiles(profiles)

  const adapter = {
    contractVersion: 1 as const,
    registry,
    parseTarget(target: string) { return parseProviderTarget(target, registry) },
    async call(target: Target, messages: unknown[], options: Record<string, unknown> = {}) {
      if (!target || typeof target.name !== 'string' || typeof target.model !== 'string') {
        throw new ProviderError({kind: 'configuration_error', provider: 'parallax_bridge', detail: 'invalid target'})
      }
      const entry = registry[target.name]
      const mapping = mappings.get(`${target.name}\0${target.model}`)
      if (!entry || entry.enabled !== true || !mapping) {
        throw new ProviderError({kind: 'configuration_error', provider: target.name, model: target.model, detail: 'provider target is unavailable'})
      }
      if (options.signal && typeof (options.signal as AbortSignal).aborted === 'boolean' && (options.signal as AbortSignal).aborted) {
        throw Object.assign(new Error('Provider completion cancelled.'), { name: 'AbortError' })
      }
      try {
        return await complete({
          ...mapping,
          messages,
          options: { ...options },
        })
      } catch (error) {
        if ((options.signal as AbortSignal | undefined)?.aborted) throw Object.assign(new Error('Provider completion cancelled.'), { name: 'AbortError' })
        throw toProviderError(error, target)
      }
    },
    async discoverModels(target?: Target) {
      const selected = target ? records.filter(record => record.provider === target.name) : records
      return {ok: true, models: selected.map(record => ({
        id: record.model,
        label: record.label,
        catalog_capabilities: record.capabilities,
      }))}
    },
    catalogCapabilities() { return staticCapabilities() },
    get rotation() { return [...rotation] },
    replaceProfiles,
  }
  return assertProviderAdapter(adapter)
}
