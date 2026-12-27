import type { Dz23MissionStatus } from '../../../shared/bridge'

const labels: Record<string, string> = {
  queued: 'Na fila', running: 'Em execução', retry_wait: 'Aguardando nova tentativa',
  paused: 'Pausada', awaiting_acceptance: 'Aguardando aceite', failed_safe: 'Falha com encerramento seguro',
  deadline_exceeded: 'Prazo excedido', superseded: 'Substituída por outro job',
  completed: 'Concluída', failed: 'Falhou', cancelled: 'Cancelada',
}

/** Display only the persisted receipts returned for this mission. */
export function MissionJobReceipts({receipts, truncated}: {
  receipts: Dz23MissionStatus['job_receipts']; truncated: boolean
}) {
  return <section aria-label="Execuções registradas" className="mt-3 border-t border-line pt-3">
    <h3 className="font-medium text-fg">Execuções registradas</h3>
    {receipts.length === 0
      ? <p className="mt-1 text-xs text-muted">Nenhum recibo disponível nesta consulta.</p>
      : <ul className="mt-2 space-y-2">
        {receipts.map((receipt) => <li key={receipt.job_id} className="rounded-md bg-surface p-2 text-xs text-muted">
          <span className="font-medium text-fg">{labels[receipt.status] ?? receipt.status}</span>
          {' · '}<code className="break-all">{receipt.job_id}</code>
          {receipt.resumed_as && <p className="mt-1 break-all">Retomada como <code>{receipt.resumed_as}</code></p>}
        </li>)}
      </ul>}
    {truncated && <p role="status" className="mt-2 text-xs text-muted">A lista de recibos está incompleta. Outros registros podem existir.</p>}
  </section>
}
