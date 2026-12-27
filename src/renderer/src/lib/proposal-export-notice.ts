export function proposalExportNotice(result: {status: 'saved'; path: string} | {status: 'canceled'}): string {
  return result.status === 'saved'
    ? `Pacote de revisão salvo em ${result.path}. Nenhuma proposta foi aplicada.`
    : 'Exportação cancelada; nenhum arquivo foi salvo.'
}
