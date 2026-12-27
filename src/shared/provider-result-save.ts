import { z } from 'zod'

export const providerResultSaveFields = z.object({
  job_id: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),
  agent: z.string().min(1).max(60),
  content: z.string().min(1).max(262144),
})
export const providerResultSaveInput = providerResultSaveFields.extend({
  request_id: z.string().uuid(),
}).strict().refine(value => new TextEncoder().encode(value.content).length <= 262144, 'Content exceeds 256 KiB')
export type ProviderResultSaveInput = z.infer<typeof providerResultSaveInput>
