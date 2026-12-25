# Cancelamento de início idempotente

Corrigida a retenção do vínculo de idempotência quando todos os clientes cancelam antes do início da operação compartilhada. A limpeza agora pertence ao ciclo de vida do flight e ocorre também quando a função de início não é chamada. Enquanto uma operação abortada ainda não terminou, o mecanismo continua recusando nova tentativa.

EVIDENCE: `npm test -- --maxWorkers=1 src/main/shared-abortable-flight.test.ts src/main/dz23-original-mission-route.test.ts` | PASS | exit 0 | 10/10.

EVIDENCE: `npm run typecheck` e `npm run lint` | PASS | exit 0.

Os testes exercitam cancelamento e nova tentativa com callbacks locais. Nenhum provedor externo foi chamado. A homologação integral do fluxo de missão permanece pendente.
