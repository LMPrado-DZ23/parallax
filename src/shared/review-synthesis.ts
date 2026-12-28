import { z } from 'zod'

// Keep the MCP request bounded before passing it to the local Python service.
export const reviewFinding = z.object({
  severity: z.enum(['critical','high','medium','low','info']),
  file: z.string().min(1).max(1024), line: z.number().int().positive(),
  evidence: z.string().min(1).max(4000), remediation: z.string().max(4000).optional(),
  message: z.string().max(4000).optional(), confidence: z.number().min(0).max(1).optional(),
}).strict()
export const reviewAnalysisInput = z.object({ findings: z.array(reviewFinding).min(1).max(100) }).strict()
export type ReviewAnalysisInput = z.infer<typeof reviewAnalysisInput>
export const reviewSynthesisInput = z.object({
  opinions: z.array(z.object({
    reviewer: z.string().min(1).max(60), verdict: z.enum(['approve','reject','abstain']),
    confidence: z.number().min(0).max(1).optional(), notes: z.string().max(4000).optional(),
    findings: z.array(reviewFinding).max(100).optional(),
  }).strict()).max(12),
}).strict()
export type ReviewSynthesisInput = z.infer<typeof reviewSynthesisInput>
