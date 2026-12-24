import { useState } from 'react'

type Result = { ready: boolean; checks: Array<{profileId: string; ready: boolean}>; detail: string }

/** Mount with a key derived from the selection so stale results cannot survive a change. */
export function AcpSelectionReadiness({ ids, verify }: {
  ids: string[]
  verify?: (ids: string[]) => Promise<Result>
}) {
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const valid = ids.length >= 2 && ids.every(Boolean) && new Set(ids).size === ids.length
  async function check() {
    if (!verify || !valid || busy) return
    setBusy(true)
    setError(false)
    setResult(null)
    try { setResult(await verify(ids)) } catch { setError(true) } finally { setBusy(false) }
  }
  return <div className="space-y-2 text-xs text-muted">
    <p>A verificação pode iniciar containers locais de isolamento. A autorização de execução será solicitada separadamente.</p>
    <button type="button" className="rounded border border-line px-3 py-2" disabled={!valid || !verify || busy} onClick={() => void check()}>
      {busy ? 'Verificando perfis…' : 'Verificar perfis selecionados'}
    </button>
    {error && <p role="alert">Não foi possível verificar os perfis.</p>}
    {result && <div role="status"><p>{result.ready ? 'Perfis verificados localmente.' : 'Verificação dos perfis bloqueada.'} {result.detail}</p>
      <ul>{result.checks.map(item => <li key={item.profileId}>{item.profileId} · {item.ready ? 'Verificado' : 'Bloqueado'}</li>)}</ul>
    </div>}
  </div>
}
