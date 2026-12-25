# Limpeza da execução CLI

O adaptador de missão aguarda `whenClean()` também quando o transporte da CLI rejeita a operação. A espera está no bloco `finally`, junto da remoção do listener de cancelamento.

EVIDENCE: `npm test -- --maxWorkers=1 src/main/cli-mission-executor.test.ts src/main/cli-agents.test.ts` | PASS | exit 0 | 101 aprovados, 1 ignorado.

EVIDENCE: `npm run typecheck` e `npm run lint` | PASS | exit 0.

O teste adicionado usa transporte simulado e confirma a espera de limpeza após rejeição. Não comprova encerramento de todos os processos nativos nem autenticação de fornecedores reais.
