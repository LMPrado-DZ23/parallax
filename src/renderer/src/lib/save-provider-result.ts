type ResultCall = (method: 'results_save', ...args: unknown[]) => Promise<unknown>

export async function saveProviderResult(call: ResultCall, content: string, missionId?: string | null, kind?: 'synthesis'): Promise<void> {
  const jobId = kind === 'synthesis' ? 'review-synthesis' : missionId || 'runtime-result'
  const agent = kind === 'synthesis' ? 'Síntese de pareceres' : 'Parallax runtime'
  const response = await call('results_save', jobId, agent, content) as { ok?: boolean; cancelled?: boolean; error?: string } | null
  if (response?.cancelled) throw new Error('Armazenamento cancelado.')
  if (!response?.ok) throw new Error(response?.error === 'disabled' ? 'Ative o armazenamento de resultados nas configurações.' : response?.error || 'Falha ao guardar resultado.')
}
