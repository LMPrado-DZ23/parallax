# H14 — streaming Responses sobre upstream Chat Completions

## Escopo

Este registro cobre somente a conversão do endpoint Responses para um upstream configurado que oferece Chat Completions, quando o cliente solicita streaming. Não demonstra a paridade integral H14, compatibilidade de todos os provedores ou funcionamento com um upstream real.

## Alteração

`/v1/responses` pede streaming ao upstream Chat Completions e converte deltas textuais e de argumentos de chamadas de ferramenta em eventos Responses enquanto a origem ainda está produzindo a resposta. Itens ganham índices estáveis quando aparecem; o objeto final mantém esses índices mesmo quando texto e chamadas chegam intercalados. Uso final é incorporado quando enviado pelo upstream.

- `finish_reason=length` resulta em `response.incomplete` com `max_output_tokens`.
- `finish_reason=content_filter` resulta em `response.incomplete` com `content_filter`.
- É necessário receber `[DONE]` e um `finish_reason`; EOF truncado falha.
- Chunk malformado, erro upstream ou tool call incompleta/inconsistente emite erro sanitizado e termina com `response.failed`, sem declarar sucesso. Se um upstream trocar o ID de uma chamada após deltas já transmitidos, esses deltas parciais não podem ser recolhidos; nenhum evento de argumentos concluídos ou conclusão de sucesso é emitido para a chamada.
- A resposta upstream é fechada em desconexão/cancelamento do consumidor.
- Upstream Responses nativo e conversão não streaming continuam pelos caminhos existentes.

Consumidores devem aguardar `response.completed` antes de tratar um function call como executável; eventos parciais podem preceder `response.failed`. A rota de conversão de Responses continua atendendo um único choice, pois `to_chat_request` não encaminha `n` para o upstream.

## Evidência executada

- `python -m pytest tests/test_proxy.py -q --tb=short --basetemp=<isolated-temp>` (em `integrations/provider-bridge`) — **PASS**, 37 testes, exit code 0, no worktree SHA `35d10ef529a88b6883db8ce048069665bdb59c1b`.
- `python -m pytest -q -p no:cacheprovider --tb=short --basetemp=<isolated-temp>` (em `integrations/provider-bridge`) — **PASS**, 333 passed, 2 skipped, exit code 0, no mesmo SHA.
- `python -m py_compile integrations/provider-bridge/ai_bridge/responses_api.py` — **PASS**, exit code 0.
- `git diff --check -- integrations/provider-bridge/ai_bridge/proxy.py integrations/provider-bridge/ai_bridge/responses_api.py integrations/provider-bridge/tests/test_proxy.py` — **PASS**, exit code 0.
- Revisão independente: confirmou a consistência entre `response.output_item.done` e o item na resposta final; registrou a limitação inerente de deltas já enviados quando um upstream viola a estabilidade do ID. Não há teste de integração com provedor real.
- CI no SHA `dce70ba419b3ec929a58c5c723630f81f8ccced5` — **SUCCESS**, os quatro jobs passaram. CI no SHA `35d10ef529a88b6883db8ce048069665bdb59c1b` — iniciada e ainda pendente quando esta nota foi escrita.

Os testes usam fixtures/mocks locais. Não houve chamada a provedor, autenticação externa ou teste de streaming com upstream real. Portanto, o fluxo real ponta a ponta permanece **NOT_VERIFIED**. O CI verde no SHA `bb40a734db50d7871ccd8f20e4593396f8b1353e` cobre o código anterior a esta mudança; esta mudança precisa de novo CI.

## Resultado e estado do requisito

Esta fatia demonstra a tradução incremental de texto e argumentos, estados terminais, índices estáveis e limpeza com fixtures locais. Ela não prova operação real por provedor, compatibilidade de todos os protocolos upstream, nem o inventário completo das funções dos três projetos. `H14` permanece `NOT_VERIFIED` e bloqueante até a reconciliação atômica G00 e a homologação mais ampla.

## Rollback

Reverter somente a alteração de `proxy.py`, `responses_api.py` e seus testes restaura o comportamento anterior, que aguarda a resposta Chat completa antes de construir SSE Responses. O passthrough nativo Responses e as chamadas não streaming não dependem desta alteração.
