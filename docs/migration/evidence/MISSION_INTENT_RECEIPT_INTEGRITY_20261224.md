# Integridade de recibos de missão

O ledger rejeita um recibo de job já associado a outra missão, alteração da chave original em uma repetição e registros pendentes com recibo não confirmado. A leitura rejeita IDs de missão, chaves originais ou jobs duplicados, preservando o arquivo para reconciliação.

EVIDENCE: testes de intent store, rota original e runtime | 41 aprovados na primeira execução. A preparação da suíte entre processos expirou em 30 s; a repetição isolada passou 2/2, exit 0.

EVIDENCE: `npm test -- --maxWorkers=1 src/main/dz23-mission-intent-store.test.ts` | PASS | exit 0 | 10/10, incluindo ledger corrompido preservado.

EVIDENCE: `npm run typecheck`, `npm run lint`, `git diff --check` | PASS | exit 0. A última alteração adicionou somente um teste.

Limites: a integridade é verificada no ledger local do projeto. Não houve chamada a provedor nem homologação integral da matriz.
