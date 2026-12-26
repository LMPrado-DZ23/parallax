import { z } from 'zod'
import { originalNativeSwarmPolicySchema } from '../shared/original-mission-policy'
import { validateDz23ProviderMissionStart, type ValidatedDz23ProviderMissionStart } from './dz23-mission-consent'

const swarmRequest = z.object({
  project_id: z.string().regex(/^parallax-[a-f0-9]{32}$/),
  mission_id: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/),
  idempotency_key: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).optional(),
  goal: z.string().min(1).max(8000).regex(/\S/),
  acceptance_criteria: z.array(z.string().min(1).max(2000).regex(/\S/)).max(32).optional(),
  roles: z.array(z.enum(['architect','backend','frontend','security','qa','devops','reviewer'])).min(1).max(7).optional(),
  routing_strategy: z.enum(['first','round_robin','provider_diversity','model_diversity','cost_optimized','latency_optimized']).optional(),
  max_iterations: z.number().int().min(1).max(20).optional(),
  resume_plan: z.literal(false).optional(),
}).strict()

export type NativeSwarmMission = Omit<z.infer<typeof swarmRequest>, 'resume_plan' | 'idempotency_key'>
export interface ValidatedNativeSwarm {
  mission: NativeSwarmMission
  targets: ValidatedDz23ProviderMissionStart['targets']
  budget: ValidatedDz23ProviderMissionStart['budget']
  maxCalls: number
}

/** Validate provider identities and prices using the existing provider policy validator.
 * The temporary DAG is solely a validation envelope and is never dispatched. */
export function validateNativeSwarm(value: unknown, rawPolicy: unknown): ValidatedNativeSwarm {
  const request = swarmRequest.parse(value)
  const policy = originalNativeSwarmPolicySchema.parse(rawPolicy)
  const [first, second] = policy.targets
  const key = (target: typeof first) => `${target.providerId}:${target.model}`
  const validated = validateDz23ProviderMissionStart({
    project_id: request.project_id, mission_id: request.mission_id, goal: request.goal,
    ...(request.acceptance_criteria ? {acceptance_criteria: request.acceptance_criteria} : {}),
    plan: {nodes: [
      {id:'validation-work',role:'worker',prompt:'Validate worker target',target:key(first)},
      {id:'validation-review',role:'reviewer',prompt:'Validate reviewer target',target:key(second),depends_on:['validation-work']},
    ]}, targets:policy.targets, dailyLimitUsd:policy.dailyLimitUsd, callLimitUsd:policy.callLimitUsd, maxCalls:policy.maxCalls,
  })
  const {idempotency_key: _key, resume_plan: _resume, ...mission} = request
  return {mission, targets:validated.targets, budget:validated.budget, maxCalls:validated.maxCalls}
}

export function nativeSwarmConsent(value: ValidatedNativeSwarm): {message:string; detail:string} {
  const clean = (text:string) => text.replace(/[\u0000-\u001f\u007f]/g, ' ')
  const destinations = value.targets.map(t => `${clean(t.providerId)}:${clean(t.model)} — ${clean(t.baseURL)} (${t.authSource})`).join('\n')
  const prices = value.budget.targets.map(t => `${clean(t.providerId)}:${clean(t.model)} — entrada US$ ${t.inputPricePerMillionUsd}/1M tokens; saída US$ ${t.outputPricePerMillionUsd}/1M tokens`).join('\n')
  return {message:`Autorizar swarm?`, detail:[
    `Objetivo: ${clean(value.mission.goal)}`,
    'O runtime enviará contexto do projeto aos destinos autorizados abaixo. A estratégia seleciona destinos deste conjunto.',
    `Destinos e credenciais\n${destinations}`, `Tarifas informadas\n${prices}`,
    `Papéis: ${(value.mission.roles ?? ['architect','security','qa']).join(', ')}. Estratégia: ${value.mission.routing_strategy ?? 'first'}. Máximo de iterações: ${value.mission.max_iterations ?? 3}.`,
    `Limite local por chamada US$ ${value.budget.callLimitUsd}; diário US$ ${value.budget.dailyLimitUsd}; máximo ${value.maxCalls} chamadas incluindo integração e retries.`,
    'Os limites locais não garantem o valor da fatura do provedor. Uma fila comprovadamente ainda não despachada pode ser recuperada automaticamente. A retomada manual ou após despacho permanece bloqueada até reconciliação.',
  ].join('\n\n')}
}
