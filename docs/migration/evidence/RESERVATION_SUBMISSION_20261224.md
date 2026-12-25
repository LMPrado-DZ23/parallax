# Reserva e identidade de chamadas

EVIDENCE: `node --test --test-concurrency=2 test/budget-reservation.test.js test/budget.test.js test/provider-attempt-ledger.test.js test/system-provider-attempts.test.js` | PASS | exit 0 | 68/68 aprovados | execução local no runtime, árvore de trabalho não commitada.

EVIDENCE: `lintSource` em src, scripts e test | PASS | exit 0 | 288 arquivos, 0 problemas.

A reserva ativa rejeita identidade de tentativa ou chamada reutilizada. A transição para submitted só pode ser reivindicada uma vez. O ledger de missão rejeita reutilização de chamada por outra tentativa histórica e eventos de outro escopo. Os testes abrangem filesystem e SQLite.

Limites: a identidade histórica está limitada ao histórico retido da missão. Nenhum provedor externo foi chamado. A suíte completa e o build precisam ser revalidados sobre a árvore final. Não houve promoção de requisitos da matriz ou publicação.
