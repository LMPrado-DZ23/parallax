import { createHash } from 'node:crypto'
import { MISSION_TASK_TYPES, type MissionTaskType } from '../shared/mission-task-types'

export interface Dz23AcpMissionStartRequest {
  project_id: string
  goal: string
  task_type?: Exclude<MissionTaskType, 'review'>
  acceptance_criteria?: string[]
  routing_mode?: 'manual' | 'adaptive'
  executor_profile_id?: string
  reviewer_profile_id?: string
  candidate_profile_ids?: string[]
}

export interface ValidatedDz23AcpMissionStart {
  mission: {
    project_id: string
    mission_id: string
    goal: string
    acceptance_criteria: string[]
    max_iterations: 1
    plan: {nodes: Array<{depends_on: string[]} & Record<string, unknown>>}
  }
  routingMode: 'manual' | 'adaptive'
  profileIds?: {executor: string; reviewer: string}
  candidateProfileIds?: string[]
}

const PROFILE_ID = /^parallax-acp-[a-f0-9]{32}$/
const PROJECT_ID = /^parallax-[a-f0-9]{32}$/
const MISSION_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,118}[A-Za-z0-9_-])?$/

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

/** Build a closed two-profile, offline ACP plan from opaque profile IDs only. */
export function validateDz23AcpMissionStartRequest(input: unknown, missionId: string): ValidatedDz23AcpMissionStart {
  if (!record(input) || Object.keys(input).some(key => !['project_id','goal','task_type','acceptance_criteria','routing_mode','executor_profile_id','reviewer_profile_id','candidate_profile_ids'].includes(key))
      || typeof input.project_id !== 'string' || !PROJECT_ID.test(input.project_id)
      || typeof input.goal !== 'string' || !input.goal.trim() || input.goal.length > 8000
      || !MISSION_ID.test(missionId)
      || (input.task_type !== undefined && (!MISSION_TASK_TYPES.includes(input.task_type as MissionTaskType) || input.task_type === 'review'))
      || (input.routing_mode !== undefined && input.routing_mode !== 'manual' && input.routing_mode !== 'adaptive')) {
    throw new TypeError('Invalid ACP mission request or independent profile selection')
  }
  const routingMode = input.routing_mode === 'adaptive' ? 'adaptive' : 'manual'
  let profileIds: {executor: string; reviewer: string} | undefined
  let candidateProfileIds: string[] | undefined
  if (routingMode === 'manual') {
    if (typeof input.executor_profile_id !== 'string' || !PROFILE_ID.test(input.executor_profile_id)
        || typeof input.reviewer_profile_id !== 'string' || !PROFILE_ID.test(input.reviewer_profile_id)
        || input.executor_profile_id === input.reviewer_profile_id || input.candidate_profile_ids !== undefined) {
      throw new TypeError('Invalid ACP mission request: manual mode requires two distinct registered profiles and no adaptive candidates')
    }
    profileIds = {executor: input.executor_profile_id, reviewer: input.reviewer_profile_id}
  } else {
    if (input.executor_profile_id !== undefined || input.reviewer_profile_id !== undefined
        || !Array.isArray(input.candidate_profile_ids) || input.candidate_profile_ids.length < 2 || input.candidate_profile_ids.length > 64
        || input.candidate_profile_ids.some(id => typeof id !== 'string' || !PROFILE_ID.test(id))
        || new Set(input.candidate_profile_ids).size !== input.candidate_profile_ids.length) {
      throw new TypeError('Adaptive ACP mission requires 2-64 unique profile candidates and no manual profile IDs')
    }
    candidateProfileIds = [...input.candidate_profile_ids]
  }
  const criteria = input.acceptance_criteria ?? []
  if (!Array.isArray(criteria) || criteria.length > 10 || criteria.some(item => typeof item !== 'string' || !item.trim() || item.length > 2000)) {
    throw new TypeError('ACP acceptance criteria must be a bounded list of nonempty text')
  }
  const goal = input.goal.trim()
  const acceptance = criteria.map(item => item.trim())
  const acceptanceText = acceptance.length ? acceptance.map((item, index) => `${index + 1}. ${item}`).join('\n') : 'Use the stated goal as the acceptance criterion.'
  return {
    mission: {
      project_id: input.project_id,
      mission_id: missionId,
      goal,
      acceptance_criteria: acceptance,
      max_iterations: 1,
      plan: {nodes: [
        {id:'execute',title:'Executar em staging isolado',role:'worker',task_type:input.task_type ?? 'code',executor:'acp',acp_policy:'STAGED_EXECUTION',prompt:`Execute o objetivo usando somente as capacidades ACP autorizadas. Critérios de aceite:\n${acceptanceText}\n\nObjetivo:\n${goal}`,depends_on:[],max_attempts:1},
        {id:'review',title:'Revisão em perfil separado, somente leitura',role:'reviewer',task_type:'review',executor:'acp',acp_policy:'READ_ONLY_REVIEW',prompt:`Revise o resultado staged do executor usando o perfil de revisão separado. Não altere arquivos nem solicite capacidades adicionais. Verifique estes critérios:\n${acceptanceText}\n\nObjetivo original:\n${goal}`,depends_on:['execute'],max_attempts:1},
      ]},
    },
    routingMode,
    ...(profileIds ? {profileIds} : {}),
    ...(candidateProfileIds ? {candidateProfileIds} : {}),
  }
}
/** Stable mission identity for MCP retries; the normalized request content is part of the key. */
export function deriveDz23McpAcpMissionId(requestId: string, input: unknown): string {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId)
      || !record(input) || Object.keys(input).some(key => !['project_id','goal','task_type','acceptance_criteria','routing_mode','executor_profile_id','reviewer_profile_id','candidate_profile_ids'].includes(key))) {
    throw new TypeError('Invalid MCP ACP request identity')
  }
  const validated=validateDz23AcpMissionStartRequest(input,`mcp-${'0'.repeat(32)}`)
  const digestInput = validated.routingMode === 'manual'
    ? [requestId,validated.mission.project_id,validated.mission.goal,validated.mission.acceptance_criteria,
      validated.profileIds!.executor,validated.profileIds!.reviewer]
    : [requestId,validated.mission.project_id,validated.mission.goal,validated.mission.acceptance_criteria,
      'adaptive', [...validated.candidateProfileIds!].sort()]
  if (input.task_type !== undefined && input.task_type !== 'code') digestInput.push(`task_type:${input.task_type}`)
  const digest=createHash('sha256').update(JSON.stringify(digestInput)).digest('hex').slice(0,32)
  return `mcp-${digest}`
}
