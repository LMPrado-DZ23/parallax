import { describe, expect, it } from 'vitest'
import { assertMissionOutputSchema } from './dz23-mission-output-schema'
import { validateDz23ProviderMissionStart } from './dz23-mission-consent'
import { validatePlan } from '../../integrations/agents-runtime/src/mission-dag.js'

const schema = () => ({
  type: 'object',
  required: ['checks'],
  properties: {
    checks: { type: 'array', items: { type: 'string', enum: ['pass', 'fail'] } },
    count: { type: 'integer' }
  }
})

function request(outputSchema: unknown) {
  return {
    project_id: 'parallax-0123456789abcdef0123456789abcdef',
    mission_id: 'schema-test',
    goal: 'Check the result',
    plan: { nodes: [
      { id: 'work', role: 'worker', prompt: 'Produce checks', target: 'openai:worker', output_schema: outputSchema },
      { id: 'review', role: 'reviewer', prompt: 'Review checks', target: 'anthropic:reviewer', depends_on: ['work'] }
    ] },
    targets: [
      { providerId: 'openai', model: 'worker', baseURL: 'https://api.openai.com/v1', authSource: 'key',
        inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 },
      { providerId: 'anthropic', model: 'reviewer', baseURL: 'https://api.anthropic.com/v1', authSource: 'oauth',
        inputPricePerMillionUsd: 1, outputPricePerMillionUsd: 2 }
    ],
    dailyLimitUsd: 0.1, callLimitUsd: 0.05, maxCalls: 5
  }
}

describe('mission output schema validation', () => {
  it('preserves the nested schema in the validated runtime mission', () => {
    const input = schema()
    const result = validateDz23ProviderMissionStart(request(input))
    expect(result.mission.plan.nodes[0].output_schema).toEqual(input)
    expect(result.mission.plan.nodes[0].output_schema).not.toBe(input)
  })

  it.each([
    {},
    { type: 'null' },
    { type: 'object', additionalProperties: false },
    { type: 'object', required: ['missing'] },
    { type: 'object', properties: { x: { type: 'string' } }, required: ['x', 'x'] },
    { type: 'array' },
    { type: 'integer', enum: [1.5] },
    { type: 'boolean', enum: [true, 'false'] },
    { type: 'string', items: { type: 'string' } }
  ])('rejects unsupported definitions before consent: %j', invalid => {
    expect(() => validateDz23ProviderMissionStart(request(invalid))).toThrow(/output_schema/)
  })

  it('rejects cyclic, excessively deep and oversized schemas', () => {
    const cyclic: Record<string, unknown> = { type: 'array' }
    cyclic.items = cyclic
    let deep: unknown = { type: 'string' }
    for (let i = 0; i < 34; i++) deep = { type: 'array', items: deep }
    for (const invalid of [cyclic, deep, { type: 'string', enum: ['á'.repeat(9000)] }]) {
      expect(() => assertMissionOutputSchema(invalid)).toThrow(/output_schema/)
    }
  })

  it.each(['alice@example.com', 'sk-abcdefghijklmnopqrstuvwxyz1234567890'])(
    'rejects sensitive schema values before consent', value => {
      expect(() => validateDz23ProviderMissionStart(request({type: 'string', enum: [value]})))
        .toThrow(/sensitive data/)
    })

  it('rejects structured output for CLI patch workers', () => {
    expect(() => validatePlan({nodes: [{id: 'work', prompt: 'Work', executor: 'cli',
      role: 'worker', cli_id: 'fixture', output_schema: schema()}]})).toThrow(/Structured output/)
  })
})
