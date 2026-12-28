import { z } from 'zod'
import { MISSION_TASK_TYPES } from './mission-task-types'

const complexityLevels = z.array(z.union([z.literal(1),z.literal(2),z.literal(3),z.literal(4)])).min(1).max(4)
const missionComplexitySchema = z.partialRecord(z.enum(MISSION_TASK_TYPES), complexityLevels)

const providerMissionTargetSchema = z.object({
  providerId:z.enum(['openai','anthropic','gemini','gemini_vertex','openrouter','groq','deepseek','mistral','xai','together']),
  model:z.string().min(1).max(256),
  baseURL:z.string().min(1).max(1024),
  authSource:z.enum(['key','oauth']),
  inputPricePerMillionUsd:z.number().finite().gt(0).max(1_000_000),
  outputPricePerMillionUsd:z.number().finite().gt(0).max(1_000_000),
  complexityByTaskType:missionComplexitySchema.optional(),
}).strict()


export const originalMissionPolicySchema = z.object({
  // Explicit opt-in to a deterministic plan when the caller supplies no DAG.
  planWhenMissing:z.literal('single_worker_review').optional(),
  routingMode:z.enum(['manual','adaptive']).optional(),
  executorTarget:z.string().min(1).max(320),
  reviewerTarget:z.string().min(1).max(320),
  targetByNode:z.record(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),z.string().min(1).max(320))
    .refine(value=>Object.keys(value).length<=30).optional(),
  targets:z.array(providerMissionTargetSchema).min(2).max(7),
  dailyLimitUsd:z.number().finite().gt(0).max(0.10),
  callLimitUsd:z.number().finite().gt(0).max(0.10),
  maxCalls:z.number().int().min(1).max(100),
}).strict()

/** Native swarm routing uses the authorized pool, without pinned DAG targets. */
export const originalNativeSwarmPolicySchema = originalMissionPolicySchema.omit({
  executorTarget:true, reviewerTarget:true, targetByNode:true, routingMode:true, planWhenMissing:true,
}).extend({planWhenMissing:z.literal('native_swarm')}).strict()

// Separate from API/OAuth targets and budgets. Native ACP resolves these opaque
// profiles and obtains desktop consent before starting any executor.
export const originalAcpPolicySchema = z.object({
  kind:z.literal('acp'),
  executorProfileId:z.string().regex(/^parallax-acp-[a-f0-9]{32}$/),
  reviewerProfileId:z.string().regex(/^parallax-acp-[a-f0-9]{32}$/),
}).strict().refine(value=>value.executorProfileId!==value.reviewerProfileId,
  'ACP executor and reviewer profiles must be distinct')

export const originalAdaptiveAcpPolicySchema = z.object({
  kind:z.literal('acp_adaptive'),
  candidateProfileIds:z.array(z.string().regex(/^parallax-acp-[a-f0-9]{32}$/)).min(2).max(64)
    .refine(ids=>new Set(ids).size===ids.length,'ACP candidates must be distinct'),
}).strict()

export const originalCliPolicySchema = z.object({
  kind:z.enum(['cli_review','cli_patch']),
  projectId:z.string().regex(/^parallax-[a-f0-9]{32}$/),
  cliId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
}).strict()

export const originalMissionDispatchPolicySchema = z.union([originalMissionPolicySchema,originalNativeSwarmPolicySchema,originalAcpPolicySchema,originalAdaptiveAcpPolicySchema,originalCliPolicySchema])
