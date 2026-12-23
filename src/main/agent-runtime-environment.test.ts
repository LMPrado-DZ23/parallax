import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { createAgentRuntimeEnvironment } from './agent-runtime-environment'

describe('createAgentRuntimeEnvironment', () => {
  it('forwards only explicit routing preferences and keeps paid dispatch disabled', () => {
    const env = createAgentRuntimeEnvironment({
      userData: 'C:\\Parallax Data', workspaceRoots: ['C:\\Project'], rotation: ['bridge:model'],
      routingEnvironment: {
        DZ23_INFERENCE_CAPABILITIES: '{"bridge:model":{"code":[2,3]}}',
        DZ23_ESCALATION_TARGET: 'bridge:strong-model',
        DZ23_ESCALATION_TASK_TYPES: 'code,review',
        DZ23_PRICES: '{"prices":{"bridge:model":{"input_per_million_usd":1,"output_per_million_usd":2}}}',
        DZ23_MAX_DAILY_COST_USD: '0.05',
        DZ23_ALLOW_PAID: 'true',
        OPENAI_API_KEY: 'must-not-cross',
        DZ23_OPENAI_API_KEY: 'must-not-cross-either',
      } as NodeJS.ProcessEnv,
    })
    expect(env).toMatchObject({
      DZ23_STATE_DIR: 'C:\\Parallax Data\\parallax-agent-runtime',
      DZ23_WORKSPACE_ROOTS: 'C:\\Project',
      DZ23_ALLOW_PAID: 'false',
      DZ23_ROTATION: 'bridge:model',
      DZ23_INFERENCE_CAPABILITIES: '{"bridge:model":{"code":[2,3]}}',
      DZ23_ESCALATION_TARGET: 'bridge:strong-model',
      DZ23_ESCALATION_TASK_TYPES: 'code,review',
      DZ23_PRICES: '{"prices":{"bridge:model":{"input_per_million_usd":1,"output_per_million_usd":2}}}',
      DZ23_MAX_DAILY_COST_USD: '0.05',
    })
    expect(env.OPENAI_API_KEY).toBeUndefined()
    expect(env.DZ23_OPENAI_API_KEY).toBeUndefined()
    expect(env.DZ23_ALLOW_PAID).toBe('false')
  })

  it('rejects an oversized routing policy before runtime initialization', () => {
    expect(() => createAgentRuntimeEnvironment({
      userData: 'data', workspaceRoots: [], rotation: [],
      routingEnvironment: { DZ23_INFERENCE_CAPABILITIES: 'x'.repeat(64 * 1024 + 1) },
    })).toThrow(/DZ23_INFERENCE_CAPABILITIES.*bytes/i)
  })

  it('resolves host workspace roots without changing their path flavor', () => {
    const platformRoot = process.platform === 'win32' ? 'C:\\tmp' : '/tmp'
    const workspace = path.join(platformRoot, 'project', '..', 'project')
    const env = createAgentRuntimeEnvironment({
      userData: path.join(platformRoot, 'Parallax Data'), workspaceRoots: [workspace], rotation: [], routingEnvironment: {},
    })
    expect(env.DZ23_STATE_DIR).toBe(path.join(platformRoot, 'Parallax Data', 'parallax-agent-runtime'))
    expect(env.DZ23_WORKSPACE_ROOTS).toBe(path.resolve(workspace))
  })

  it('keeps sandbox default-off even when process env contains sandbox settings', () => {
    const env = createAgentRuntimeEnvironment({ userData: 'data', workspaceRoots: [], rotation: [], routingEnvironment: {} })
    expect(Object.keys(env).some(key => key.startsWith('DZ23_SANDBOX_'))).toBe(false)
  })

  it('forwards validated sandbox allowlist only', () => {
    const env = createAgentRuntimeEnvironment({ userData: 'data', workspaceRoots: [], rotation: [], sandboxEnvironment: {
      DZ23_SANDBOX_ENABLED: 'true', DZ23_SANDBOX_COMMANDS: 'npm test;;node --test', DZ23_SANDBOX_MODE: 'process',
      DZ23_SANDBOX_TIMEOUT_MS: '30000', DZ23_SANDBOX_MAX_OUTPUT_CHARS: '50000', DZ23_SANDBOX_MAX_STAGING_BYTES: '67108864',
      OPENAI_API_KEY: 'secret', DZ23_SANDBOX_SECRET: 'secret',
    } as never })
    expect(env.DZ23_SANDBOX_ENABLED).toBe('true')
    expect(env.DZ23_SANDBOX_COMMANDS).toBe('npm test;;node --test')
    expect(env.OPENAI_API_KEY).toBeUndefined()
    expect(env.DZ23_SANDBOX_SECRET).toBeUndefined()
  })

  it.each([
    { DZ23_SANDBOX_ENABLED: 'yes' }, { DZ23_SANDBOX_MODE: 'shell' },
    { DZ23_SANDBOX_COMMANDS: 'npm test;;;;node --test' }, { DZ23_SANDBOX_IMAGE: '../bad image' },
    { DZ23_SANDBOX_TIMEOUT_MS: '999999999' }, { DZ23_SANDBOX_MAX_OUTPUT_CHARS: '0' },
    { DZ23_SANDBOX_MAX_STAGING_BYTES: '9999999999' }, { DZ23_SANDBOX_IMAGE: 'x'.repeat(4097) },
    { DZ23_SANDBOX_ENABLED: 'true', DZ23_SANDBOX_COMMANDS: 'npm' },
  ])('rejects malformed or oversized sandbox config: %o', sandboxEnvironment => {
    expect(() => createAgentRuntimeEnvironment({ userData: 'data', workspaceRoots: [], rotation: [], sandboxEnvironment })).toThrow()
  })
})
