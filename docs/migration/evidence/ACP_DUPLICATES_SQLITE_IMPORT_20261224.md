# Roteamento ACP e importação SQLite

O roteador rejeita todas as declarações de um profileId duplicado, independentemente da ordem de descoberta. A importação SQLite verifica a ausência de dados antes de escrever a política de admissão e restaura os bytes anteriores quando a importação lança erro após essa escrita. A transação continua verificando a ausência de dados antes de inserir.

EVIDENCE: `npm exec vitest run -- src/main/dz23-acp-profile-routing.test.ts src/main/acp-routing-binding.test.ts` | 17/17 PASS | exit 0.

EVIDENCE: `npm run lint; npm run typecheck` | PASS | exit 0.

EVIDENCE: `node --test test/sqlite-memory-snapshot.test.js` em integrations/agents-runtime | 2/2 PASS | exit 0. Inclui destino ocupado com política diferente, rejeição, preservação da política e escrita posterior.

LIMITES: a auditoria independente identificou a escrita prematura da política por inspeção. A interrupção abrupta entre arquivos e commit SQLite, falhas de armazenamento e falha de rollback ainda exigem ensaios específicos. G03/H12 e ROUTE-01 permanecem NOT_VERIFIED integralmente. Não houve publicação nem chamadas pagas.
