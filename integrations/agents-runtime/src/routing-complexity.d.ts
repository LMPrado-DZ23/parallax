export interface ComplexityAssessment {
  level: 1 | 2 | 3 | 4
  score: number
  highRiskSignals: string[]
  unknownRiskSignals: string[]
  riskSignalsTruncated: boolean
  signals: Record<string, number>
  unknownSignals: string[]
  permissionEffect: 'none'
}

export function classifyComplexity(input: Record<string, unknown>): ComplexityAssessment
