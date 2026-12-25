# Recuperação do sidecar e desconexão

Revisão independente de leitura identificou falha persistente após saída inesperada do sidecar. A nova chamada explícita pode iniciar um processo novo. Operações pendentes são rejeitadas e não são repetidas automaticamente. Eventos tardios do processo anterior são ignorados.

O gateway aborta o transporte quando o cliente desconecta. A espera pelo transporte respeita o cancelamento, mantendo a drenagem limitada no fechamento. Respostas tardias têm o corpo cancelado.

EVIDENCE: `npm exec vitest run -- src/main/provider-bridge-host.test.ts src/main/dz23-provider-gateway.test.ts` | PASS 40/40 | exit 0

EVIDENCE: `npm run typecheck` | PASS | exit 0

EVIDENCE: `npm run lint; npm test; npm run build` | PASS lint e build, 847 testes passaram e 1 foi ignorado | exit 0

Branch `codex/v41-parallax-integration`, HEAD `6c655cd97482f9b528b810910eab778e948a3cd3`, alterações locais não commitadas. Testes usam processos e transportes controlados. Integração real com provedores não verificada neste bloco. Nenhum push ou gasto realizado.
