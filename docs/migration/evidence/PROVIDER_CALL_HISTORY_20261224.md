# Identidade histórica de chamadas

O ledger de tentativas rejeita um `provider_call_id` associado a outra tentativa histórica da mesma missão, inclusive após sucesso. A verificação ocorre na mutação atômica da missão. Repetições idênticas da mesma transição permanecem idempotentes.

O teste novo e o teste de capacidade do ledger passaram isoladamente com exit 0. A primeira execução do arquivo completo teve 23/25 aprovados. Um fixture reutilizava IDs artificialmente e foi corrigido. Outro teste atingiu o prazo de missão durante gravações locais lentas. A repetição desse caso com SQLite passou, 1/1, usando um prazo maior exclusivo da fixture. O teste original em filesystem sob esse ambiente permanece sem aprovação após a alteração.

`npm run check` no runtime terminou com exit 0, 288 arquivos e 0 problemas. A proteção histórica abrange a missão e seu ledger retido, sem comprovar unicidade entre missões ou após remoção do histórico. Nenhum provedor externo foi chamado.

Novos testes reabrem os backends filesystem e SQLite e confirmam a rejeição da chamada histórica. A seleção dos três testes de identidade passou com exit 0. A repetição do cenário DAG com SQLite também passou, 1/1, com prazo ampliado apenas na fixture. A verificação equivalente em filesystem sob carga permanece pendente.
