export interface MissionComplexityNode {
  id: string
  title: string
  prompt: string
  depends_on: readonly string[]
}

export interface MissionComplexitySignals {
  steps: number
  toolCalls: number
  filesTouched: number
  constraints: number
  dependencies: number
  ambiguity: number
  priorFailures: number
  highRiskSignals: string[]
}

export interface CliMissionTask {
  id: string
  title: string
  role: 'reviewer' | 'worker'
  task_type?: string
  prompt: string
  cli_id: string
  attempt: number
  attempt_id: string
  generation: number
  plan_hash: string
}

export interface CliMissionExecutorInput {
  task: CliMissionTask
  job: {id: string; project_id: string; mission_id: string; nodes: readonly unknown[]}
  signal: AbortSignal
}

export type CliMissionExecutor = (input: CliMissionExecutorInput) => Promise<{
  status: 'completed'
  content: string
}>

export function validatePlan(plan: {nodes: readonly unknown[]}): Array<Record<string, unknown>>
export function runDag(job: Record<string, unknown>, options: {
  router: unknown
  memory: unknown
  parallel?: number
  stopError?: (...args: unknown[]) => Error
  acpExecutor?: (...args: unknown[]) => Promise<unknown>
  cliExecutor?: CliMissionExecutor
}): Promise<unknown>

/** Conservative routing inputs derived from an already validated DAG node. */
export function missionTaskComplexitySignals(node: MissionComplexityNode, attempt: number, missionGoal?: string): MissionComplexitySignals
