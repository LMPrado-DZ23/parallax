# Auditoria independente do executor ACP REV-01

Estado PARTIAL. Revisão do worktree local, sem aprovação da matriz. Escopo limitado ao executor ACP, composição Docker e integração DAG. Nenhum provedor ou daemon foi chamado.

## ACP-A01 — Escalada sem callbacks de persistência e orçamento

Severidade alta para consumidores que invoquem o executor sem os callbacks. Em `src/acp-mission-executor.js:266,283` a ausência de `claimDispatch` permite prompts sem reserva. Em `:434–435` a ausência de `recordRouteAttempt` transforma a gravação em operação vazia. Em `:450–462` a escalada ainda pode ocorrer com hash de decisão válido.

Reprodução local executada com `node --input-type=module` e dependências ACP em memória, `networkDisabled:true`, `routeDecisionSha256` válido, resolução primary/fallback e tarefa com schema JSON. O agente primário devolveu texto inválido duas vezes e o fallback devolveu JSON válido. O objeto de tarefa não continha os callbacks. Saída `{"launches":["primary","fallback"],"hasEscalation":true,"recordRouteAttempt":"absent","claimDispatch":"absent"}`; exit 0. Nenhum processo de agente real foi iniciado.

O caminho normal em `src/mission-dag.js:237–244` fornece ambos os callbacks e persiste a reserva. A reprodução demonstra uma lacuna no contrato do executor exportado, sem comprovar bypass desse caminho normal. Recomenda-se exigir os callbacks antes de permitir escalada e exigir reserva explícita em cada prompt no caminho gerenciado. Adicionar testes negativos para ausência e rejeição dos callbacks.

## ACP-A02 — Falha de registro confundida com falha de execução

Severidade média, verificação estática. Em `src/acp-mission-executor.js:442–445`, a gravação de `result_received` está no mesmo bloco try da execução. Uma falha de persistência entra na classificação de erro do primário. O fluxo normalmente registra `unknown` e interrompe, mas perde a distinção entre resultado recebido e falha de checkpoint. Uma exceção de callback com campos de elegibilidade pode alcançar a lógica de escalada em `:450–455`. Separar os blocos e impedir escalada por erro de persistência. Reproduzir com callback que falha ao registrar `result_received` após resposta válida e verificar ausência de fallback, inclusive com erro contendo campos `verifiedPrelaunch` e `effects`.

## Cobertura e limites

### Reprodução adicional de ACP-A02

Executado `node --input-type=module` com agente em memória retornando sucesso e callback de checkpoint lançando erro sintético com `verifiedPrelaunch:true`, `effects:'none'` e `code:'acp_runtime_unavailable'`. Saída `{"launches":["primary","fallback"],"events":["primary:prepared","primary:result_received","primary:failed_before_effect","fallback:prepared","fallback:result_received"]}`; exit 0. A reprodução comprova a confusão de origem do erro, sem comprovar que o persistidor real produza esses campos. Separar os blocos de execução e registro e testar que falha de checkpoint após sucesso nunca autoriza fallback.

`node --test test/acp-mission-executor.test.js`, em `integrations/agents-runtime`, exit 0, 43 testes passaram. Fixtures exercitam escrita, limpeza, cancelamento, orçamento e escalada. A verificação não inclui isolamento Docker real, rede ou modelos reais. A alegação de ausência de efeito depende da composição confiável que efetivamente desabilita egress e controla o broker. Não foi executado teste de exploração do isolamento do SO.
