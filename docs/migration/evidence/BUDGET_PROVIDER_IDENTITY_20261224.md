# Identidade de reservas de orçamento

Os dois backends agora rejeitam uma nova reserva que reutilize `attempt_id` ou `provider_call_id` de outra reserva ativa. A verificação ocorre dentro da transação de reserva. Repetir a mesma reserva com conteúdo idêntico continua idempotente.

`node --test --test-name-pattern='rejects reused provider identities' test/budget-reservation.test.js` em `integrations/agents-runtime` terminou com exit 0, 2 aprovados. `node --check src/budget-reservation-identity.js` terminou com exit 0.

A primeira execução do arquivo completo teve 11 aprovados e 1 falha de limpeza de arquivo SQLite aberto no Windows. Corrigi a ordem de fechamento e remoção. A nova execução do arquivo completo passou com 12/12. Os testes de missão ACP passaram com 39/39.

O `npm run check` encontrou dois arquivos acima do limite de linhas, um deles já acima do limite no HEAD. Movi os auxiliares de transição e resumo DAG para o módulo de suporte, preservando as exportações. Após os ajustes, `npm run check` terminou com exit 0, 288 arquivos JavaScript e 0 problemas de lint. O lint estático em memória também passou em 288 arquivos.

Esta proteção cobre reservas ativas. Reutilização após liquidação exige análise dos registros históricos e dos ledgers de tentativa. Não houve chamadas a provedores ou promoção de IDs da matriz.
