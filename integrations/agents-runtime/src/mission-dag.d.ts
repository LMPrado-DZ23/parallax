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

/** Conservative routing inputs derived from an already validated DAG node. */
export function missionTaskComplexitySignals(node: MissionComplexityNode, attempt: number, missionGoal?: string): MissionComplexitySignals
