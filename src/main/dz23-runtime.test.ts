import { describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, delimiter, join, parse, resolve } from 'node:path'
import { config } from './agent-runtime-entry.js'
import { dz23RuntimeEnvironment, resolveDz23Node, supportedNodeVersion } from './dz23-runtime'

describe('DZ23 standalone Node runtime', () => {
  it('resolves an absolute Node runtime only when its version and node:sqlite capability meet the DZ23 floor', async () => {
    const runtime = await resolveDz23Node({ PATH: dirname(process.execPath) })
    expect(runtime?.executable).toBe(process.execPath)
    expect(supportedNodeVersion(runtime?.version ?? '')).toBe(runtime?.version)
  })

  it('enforces the source runtime SQLite version floor', () => {
    expect(supportedNodeVersion('v22.12.0')).toBeNull()
    expect(supportedNodeVersion('v22.13.0')).toBe('v22.13.0')
    expect(supportedNodeVersion('v24.0.0')).toBe('v24.0.0')
    expect(supportedNodeVersion('v21.7.0')).toBeNull()
  })

  it('prefers the explicit absolute runtime over PATH candidates', async () => {
    const runtime = await resolveDz23Node({
      PARALLAX_DZ23_NODE: process.execPath,
      PATH: `${dirname(process.execPath)}${delimiter}${dirname(process.execPath)}`,
    })
    expect(runtime?.executable).toBe(process.execPath)
  })

  it('skips a broken explicit candidate and falls back to the next compatible PATH runtime', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-node-runtime-fallback-'))
    try {
      const broken = join(root, process.platform === 'win32' ? 'broken.exe' : 'broken-node')
      await writeFile(broken, 'not an executable', 'utf8')
      const runtime = await resolveDz23Node({PARALLAX_DZ23_NODE: broken, PATH: dirname(process.execPath)})
      expect(runtime?.executable).toBe(process.execPath)
    } finally {
      await rm(root, {recursive: true, force: true})
    }
  })

  it('removes provider credentials and arbitrary inherited environment values', () => {
    expect(dz23RuntimeEnvironment({
      PATH: 'safe-path',
      SYSTEMROOT: 'windows-root',
      OPENAI_API_KEY: 'must-not-cross',
      GEMINI_API_KEY: 'must-not-cross',
      PARALLAX_DZ23_NODE: 'must-not-cross',
      CUSTOM_SECRET: 'must-not-cross',
    }, 'isolated-state')).toEqual({ PATH: 'safe-path', SYSTEMROOT: 'windows-root', DZ23_STATE_DIR: 'isolated-state' })
  })

  it('forwards only bounded non-secret adaptive-routing declarations to mission runtimes', () => {
    const env = dz23RuntimeEnvironment({
      PATH: 'safe-path',
      DZ23_INFERENCE_CAPABILITIES: '{"openai:gpt-small":{"code":[1,2]},"anthropic:claude-opus":{"code":[1,2,3,4]}}',
      DZ23_ESCALATION_TARGET: 'anthropic:claude-opus',
      DZ23_ESCALATION_TASK_TYPES: 'security,ops',
      DZ23_ESCALATION_CAPABILITIES: '{"openai:gpt-small":{"code":1},"anthropic:claude-opus":{"code":4}}',
      OPENAI_API_KEY: 'must-not-cross',
      DZ23_ALLOW_PAID: 'true',
      DZ23_PRICES: 'must-not-cross',
    }, 'isolated-state')
    expect(env.DZ23_INFERENCE_CAPABILITIES).toContain('claude-opus')
    expect(env.DZ23_ESCALATION_TARGET).toBe('anthropic:claude-opus')
    expect(env.DZ23_ESCALATION_TASK_TYPES).toBe('security,ops')
    expect(env.DZ23_ESCALATION_CAPABILITIES).toContain('"code":4')
    const parsed = config(env)
    expect(parsed.inferenceCapabilities).toEqual({
      'openai:gpt-small': { code: [1, 2] }, 'anthropic:claude-opus': { code: [1, 2, 3, 4] },
    })
    expect(parsed.escalationCapabilities).toEqual({
      'openai:gpt-small': { code: 1 }, 'anthropic:claude-opus': { code: 4 },
    })
    expect(parsed.escalationTarget).toBe('anthropic:claude-opus')
    expect(env.OPENAI_API_KEY).toBeUndefined()
    expect(env.DZ23_PRICES).toBeUndefined()
    expect(env.DZ23_ALLOW_PAID).toBeUndefined()
    expect(() => dz23RuntimeEnvironment({ DZ23_INFERENCE_CAPABILITIES: 'x'.repeat(64 * 1024 + 1) }, 'state')).toThrow(/routing declarations exceed/i)
  })

  it('passes only explicit unique workspace roots through bounded JSON, preserving commas in paths', () => {
    const roots = [join(tmpdir(), 'project,one'), join(tmpdir(), 'project-two')]
    const runtime = dz23RuntimeEnvironment({PATH:'safe-path',DZ23_WORKSPACE_ROOTS_JSON:'["inherited-root"]'}, 'state', false,
      undefined, undefined, undefined, roots)
    expect(JSON.parse(runtime.DZ23_WORKSPACE_ROOTS_JSON)).toEqual(roots.map(root => resolve(root)))
    expect(runtime.DZ23_WORKSPACE_ROOTS).toBeUndefined()
    expect(() => dz23RuntimeEnvironment({}, 'state', false, undefined, undefined, undefined, [roots[0], roots[0]])).toThrow(/unique absolute/)
    expect(() => dz23RuntimeEnvironment({}, 'state', false, undefined, undefined, undefined, [parse(tmpdir()).root])).toThrow(/non-root/)
  })

  it('passes ACP profile IDs only from an explicit main-process composition and keeps it separate from provider credentials', () => {
    const roots = [join(tmpdir(), 'acp-project')]
    const acpMission = {projectId:`parallax-${'a'.repeat(32)}`, profiles:[{id:'executor-v1'}, {id:'reviewer-v1'}],
      taskProfiles:{execute:'executor-v1', review:'reviewer-v1'}}
    const runtime = dz23RuntimeEnvironment({PATH:'safe-path', DZ23_ACP_PROJECT_ID:'inherited-project',
      DZ23_ACP_PROFILE_CATALOG_JSON:'inherited-catalog', DZ23_ACP_TASK_PROFILES_JSON:'inherited-mapping',
      GEMINI_API_KEY:'must-not-cross'}, 'state', false, undefined, undefined, undefined, roots, acpMission)
    expect(runtime.DZ23_ACP_PROJECT_ID).toBe(acpMission.projectId)
    expect(JSON.parse(runtime.DZ23_ACP_PROFILE_CATALOG_JSON)).toEqual(acpMission.profiles)
    expect(JSON.parse(runtime.DZ23_ACP_TASK_PROFILES_JSON)).toEqual(acpMission.taskProfiles)
    expect(runtime.DZ23_ACP_ROUTE_DECISION_SHA256).toBeUndefined()
    expect(() => dz23RuntimeEnvironment({}, 'state', false, undefined, undefined, undefined, roots,
      {...acpMission,taskProfiles:{execute:['executor-v1','fallback-v1'],review:'reviewer-v1'}})).toThrow(/fingerprint/)
    for (const routeDecisionSha256 of [['a'.repeat(64)], null, '', 'A'.repeat(64)]) {
      expect(() => dz23RuntimeEnvironment({}, 'state', false, undefined, undefined, undefined, roots,
        {...acpMission, routeDecisionSha256:routeDecisionSha256 as unknown as string})).toThrow()
    }
    expect(dz23RuntimeEnvironment({}, 'state', false, undefined, undefined, undefined, roots,
      {...acpMission, routeDecisionSha256:'a'.repeat(64)}).DZ23_ACP_ROUTE_DECISION_SHA256).toBe('a'.repeat(64))
    expect(runtime.GEMINI_API_KEY).toBeUndefined()
    expect(() => dz23RuntimeEnvironment({}, 'state', false, {url:'http://127.0.0.1:49152/v1/request',token:'a'.repeat(64),routes:[]},
      undefined, undefined, roots, acpMission)).toThrow(/cannot share provider API\/OAuth/)
    expect(() => dz23RuntimeEnvironment({}, 'state', false, undefined, undefined, undefined, roots,
      {...acpMission, taskProfiles:{execute:'executor-v1'}})).toThrow(/bounded/)
  })

  it('passes local mission control only as a validated main-process single-mission capability', () => {
    const control={projectId:'project-a',missionId:'mission-a',ownerCapability:'a'.repeat(64)}
    const runtime=dz23RuntimeEnvironment({PATH:'safe-path',DZ23_PARALLAX_CONTROL_CAPABILITY:'inherited',DZ23_PARALLAX_CONTROL_MISSION_ID:'other'},
      'state',false,undefined,undefined,undefined,undefined,undefined,control)
    expect(runtime.DZ23_PARALLAX_CONTROL_PROJECT_ID).toBe('project-a')
    expect(runtime.DZ23_PARALLAX_CONTROL_MISSION_ID).toBe('mission-a')
    expect(runtime.DZ23_PARALLAX_CONTROL_CAPABILITY).toBe(control.ownerCapability)
    expect(dz23RuntimeEnvironment({PATH:'safe-path',DZ23_PARALLAX_CONTROL_CAPABILITY:'inherited'},'state').DZ23_PARALLAX_CONTROL_CAPABILITY).toBeUndefined()
    expect(()=>dz23RuntimeEnvironment({},'state',false,undefined,undefined,undefined,undefined,undefined,{...control,ownerCapability:'short'})).toThrow(/single-mission/)
  })

  it('only passes a validated provider gateway capability to the explicitly selected DZ23 runtime', () => {
    const gateway = {url:'http://127.0.0.1:49152/v1/request',token:'a'.repeat(64),routes:[{
      providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:['/v1/models'],POST:['/v1/chat/completions']},models:['gpt-test'],
      auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const},
    }]}
    const runtime = dz23RuntimeEnvironment({PATH:'safe-path',DZ23_PROVIDER_GATEWAY_TOKEN:'inherited-token',
      DZ23_PRICES:'{"openai:gpt-test":{"input_per_million_usd":999,"output_per_million_usd":999}}',
      DZ23_PRICES_FILE:'C:\\untrusted\\prices.json',DZ23_MAX_DAILY_COST_USD:'999'},'state',false,gateway,
      {providerId:'openai',model:'gpt-test',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8,dailyLimitUsd:0.1})
    expect(runtime.DZ23_PROVIDER_GATEWAY_URL).toBe(gateway.url)
    expect(runtime.DZ23_PROVIDER_GATEWAY_TOKEN).toBe(gateway.token)
    expect(JSON.parse(runtime.DZ23_PROVIDER_GATEWAY_ROUTES)).toEqual(gateway.routes)
    expect(runtime.DZ23_ROTATION).toBe('openai:gpt-test')
    expect(JSON.parse(runtime.DZ23_PRICES)).toEqual({'openai:gpt-test':{input_per_million_usd:2,output_per_million_usd:8}})
    expect(runtime.DZ23_PRICES_FILE).toBeUndefined()
    expect(runtime.DZ23_MAX_DAILY_COST_USD).toBe('0.1')
    expect(dz23RuntimeEnvironment({PATH:'safe-path',DZ23_PROVIDER_GATEWAY_TOKEN:'inherited-token'},'state').DZ23_PROVIDER_GATEWAY_TOKEN).toBeUndefined()
  })

  it('rejects malformed or oversized provider gateway capabilities before spawning a runtime', () => {
    const route = {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-test'],
      auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const}}
    expect(() => dz23RuntimeEnvironment({},'state',false,{url:'http://127.0.0.1:49152/v1/request',token:'bad',routes:[route]})).toThrow(/session/i)
    expect(() => dz23RuntimeEnvironment({},'state',false,{url:'http://127.0.0.1:49152/v1/request',token:'b'.repeat(64),routes:[route,{...route,providerId:'other',auth:{...route.auth,providerId:'other'}}]})).toThrow(/origins/i)
    expect(() => dz23RuntimeEnvironment({},'state',false,{url:'http://127.0.0.1:49152/v1/request',token:'b'.repeat(64),routes:[route]},
      {providerId:'openai',model:'gpt-test',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8,dailyLimitUsd:0.11})).toThrow(/\$0.10/i)
  })

  it('pins mission routing to every explicitly priced gateway target under shared daily and per-call ceilings', () => {
    const routes = [
      {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-executor'],
        auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const}},
      {providerId:'anthropic',origin:'https://api.anthropic.com',baseURL:'https://api.anthropic.com/v1',paths:{GET:[],POST:['/v1/messages']},models:['claude-reviewer'],
        auth:{providerId:'anthropic',header:'x-api-key',source:'key' as const}},
    ]
    const budget = {targets:[
      {providerId:'openai',model:'gpt-executor',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8},
      {providerId:'anthropic',model:'claude-reviewer',inputPricePerMillionUsd:3,outputPricePerMillionUsd:15},
    ],dailyLimitUsd:0.1,callLimitUsd:0.04}
    const runtime = dz23RuntimeEnvironment({OPENAI_API_KEY:'must-not-cross',ANTHROPIC_API_KEY:'must-not-cross'},'state',false,
      {url:'http://127.0.0.1:49152/v1/request',token:'c'.repeat(64),routes},undefined,budget)
    expect(runtime.DZ23_ROTATION).toBe('openai:gpt-executor,anthropic:claude-reviewer')
    expect(JSON.parse(runtime.DZ23_PRICES)).toEqual({
      'openai:gpt-executor':{input_per_million_usd:2,output_per_million_usd:8},
      'anthropic:claude-reviewer':{input_per_million_usd:3,output_per_million_usd:15},
    })
    expect(runtime.DZ23_ALLOW_PAID).toBe('true')
    expect(runtime.DZ23_COST_POLICY).toBe('deny_unknown_cost')
    expect(runtime.DZ23_MAX_DAILY_COST_USD).toBe('0.1')
    expect(runtime.DZ23_MAX_CALL_COST_USD).toBe('0.04')
    expect(runtime.OPENAI_API_KEY).toBeUndefined()
    expect(runtime.ANTHROPIC_API_KEY).toBeUndefined()
  })

  it('passes only the authorized adaptive capability map and disables inherited escalation targets', () => {
    const routes = [
      {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-executor'],
        auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const}},
      {providerId:'anthropic',origin:'https://api.anthropic.com',baseURL:'https://api.anthropic.com/v1',paths:{GET:[],POST:['/v1/messages']},models:['claude-reviewer'],
        auth:{providerId:'anthropic',header:'x-api-key',source:'key' as const}},
    ]
    const runtime = dz23RuntimeEnvironment({DZ23_INFERENCE_CAPABILITIES:'{"outside:pool":{"code":[4]}}',
      DZ23_ESCALATION_TARGET:'outside:pool',DZ23_ESCALATION_TASK_TYPES:'code',DZ23_ESCALATION_CAPABILITIES:'{"code":[4]}',
      OPENAI_API_KEY:'must-not-cross',ANTHROPIC_API_KEY:'must-not-cross'},'state',false,
      {url:'http://127.0.0.1:49152/v1/request',token:'e'.repeat(64),routes},undefined,
      {routingMode:'adaptive',targets:[
        {providerId:'openai',model:'gpt-executor',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8,complexityByTaskType:{code:[2,3,4],review:[1,2,3,4]}},
        {providerId:'anthropic',model:'claude-reviewer',inputPricePerMillionUsd:3,outputPricePerMillionUsd:15,complexityByTaskType:{review:[2,3,4]}},
      ],dailyLimitUsd:0.1,callLimitUsd:0.04})
    expect(JSON.parse(runtime.DZ23_INFERENCE_CAPABILITIES)).toEqual({
      'openai:gpt-executor':{code:[2,3,4],review:[1,2,3,4]},
      'anthropic:claude-reviewer':{review:[2,3,4]},
    })
    expect(runtime.DZ23_ADAPTIVE_ROUTING).toBe('true')
    expect(runtime.DZ23_ROUTING_POLICY).toBe('free-first')
    expect(runtime.DZ23_ESCALATION_TARGET).toBeUndefined()
    expect(runtime.DZ23_ESCALATION_TASK_TYPES).toBeUndefined()
    expect(runtime.DZ23_ESCALATION_CAPABILITIES).toBeUndefined()
    expect(runtime.OPENAI_API_KEY).toBeUndefined()
    expect(runtime.ANTHROPIC_API_KEY).toBeUndefined()
    expect(() => dz23RuntimeEnvironment({},'state',false,{url:'http://127.0.0.1:49152/v1/request',token:'e'.repeat(64),routes},undefined,
      {routingMode:'adaptive',targets:[
        {providerId:'openai',model:'gpt-executor',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8,complexityByTaskType:{design:[2]}},
        {providerId:'anthropic',model:'claude-reviewer',inputPricePerMillionUsd:3,outputPricePerMillionUsd:15,complexityByTaskType:{review:[2]}},
      ],dailyLimitUsd:0.1,callLimitUsd:0.04})).toThrow(/independent-review capability declarations/i)
  })

  it('rejects mission targets without exact gateway matches, prices, or an allowed cost ceiling', () => {
    const route = {providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-executor'],
      auth:{providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key' as const}}
    const gateway = {url:'http://127.0.0.1:49152/v1/request',token:'d'.repeat(64),routes:[route]}
    const validTarget = {providerId:'openai',model:'gpt-executor',inputPricePerMillionUsd:2,outputPricePerMillionUsd:8}
    const base = {targets:[validTarget,{providerId:'other',model:'other-model',inputPricePerMillionUsd:1,outputPricePerMillionUsd:1}],dailyLimitUsd:0.1,callLimitUsd:0.05}
    expect(() => dz23RuntimeEnvironment({},'state',false,gateway,undefined,base)).toThrow(/match the authorized gateway/)
    expect(() => dz23RuntimeEnvironment({},'state',false,gateway,undefined,{...base,targets:[validTarget,validTarget]})).toThrow(/unique/)
    expect(() => dz23RuntimeEnvironment({},'state',false,gateway,undefined,{...base,dailyLimitUsd:0.11})).toThrow(/\$0.10/i)
    expect(() => dz23RuntimeEnvironment({},'state',false,gateway,undefined,{...base,callLimitUsd:0.2})).toThrow(/\$0.10/i)
  })

  it('enables Electron Node mode only for the selected embedded runtime', () => {
    expect(dz23RuntimeEnvironment({PATH: 'safe-path', ELECTRON_RUN_AS_NODE: '1'}, 'state')).toEqual({
      PATH: 'safe-path', DZ23_STATE_DIR: 'state',
    })
    expect(dz23RuntimeEnvironment({PATH: 'safe-path', OPENAI_API_KEY: 'strip'}, 'state', true)).toEqual({
      PATH: 'safe-path', DZ23_STATE_DIR: 'state', ELECTRON_RUN_AS_NODE: '1',
    })
  })

  it('does not resolve a relative explicit executable or a missing PATH candidate', async () => {
    expect(await resolveDz23Node({ PARALLAX_DZ23_NODE: 'node', PATH: '' })).toBeNull()
  })
})
