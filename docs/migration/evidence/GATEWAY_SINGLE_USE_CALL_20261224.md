# Gateway — proteção local contra reenvio

O gateway consome cada `provider_call_id` autorizado uma única vez durante sua vida útil. O reenvio retorna 409 antes de consultar credenciais ou chamar o transporte. O ID permanece consumido após falha, pois o efeito externo pode ser desconhecido. A proteção não persiste após reinício e não substitui o ledger durável.

`npm test -- --maxWorkers=1 src/main/dz23-provider-gateway.test.ts` terminou com exit 0, 28 aprovados. O teste usa transporte local simulado e verifica reenvio após falha, além de uma nova chamada com ID distinto. Dois testes antigos que reutilizavam o mesmo ID foram ajustados para representar chamadas distintas. A primeira execução falhou nesses dois casos, a segunda passou.

O gateway também impede reutilizar `reservation_id` ou `attempt_id` com um novo `provider_call_id`. Os três identificadores são consumidos juntos após autorização. O teste cobre cada reutilização e uma nova chamada com os três IDs distintos.

Na rechecagem final, os 28 testes do gateway, lint, typecheck e `git diff --check` terminaram com exit 0. Nenhuma chamada externa foi realizada. Não houve promoção de requisito.
