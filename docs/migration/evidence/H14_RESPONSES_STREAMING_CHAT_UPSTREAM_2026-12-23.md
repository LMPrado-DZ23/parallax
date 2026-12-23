# H14 — streaming Responses sobre upstream Chat Completions

## Escopo

Este registro cobre somente a conversão do endpoint Responses para um upstream configurado que oferece Chat Completions, quando o cliente solicita streaming. Não demonstra a paridade integral H14, compatibilidade de todos os provedores ou funcionamento com um upstream real.

## Alteração

`/v1/responses` agora pede streaming ao upstream Chat Completions e converte cada delta textual em eventos Responses enquanto a origem ainda está produzindo a resposta. O fluxo mantém o mesmo `response_id`, `item_id` e índices até o estado terminal. Uso final é incorporado quando enviado pelo upstream.

- `finish_reason=length` resulta em `response.incomplete` com `max_output_tokens`.
- `finish_reason=content_filter` resulta em `response.incomplete` com `content_filter`.
- É necessário receber `[DONE]` e um `finish_reason`; EOF truncado falha.
- Chunk malformado, erro upstream ou tool call não representável emite erro sanitizado e termina com `response.failed`, sem declarar sucesso.
- A resposta upstream é fechada em desconexão/cancelamento do consumidor.
- Upstream Responses nativo e conversão não streaming continuam pelos caminhos existentes.

Tool calls em streaming continuam sem tradução incremental: são rejeitadas com erro explícito. A rota de conversão de Responses continua atendendo um único choice, pois `to_chat_request` não encaminha `n` para o upstream.

## Evidência executada

- `python -m pytest tests/test_proxy.py -q --tb=short --basetemp=.pytest-h14-final2` (em `integrations/provider-bridge`) — **PASS**, 34 testes, exit code 0.
- `python -m pytest -q -p no:cacheprovider --tb=short --basetemp=.pytest-h14-full` (em `integrations/provider-bridge`) — **PASS**, 330 passed, 2 skipped, exit code 0.
- `python -m py_compile integrations/provider-bridge/ai_bridge/responses_api.py` — **PASS**, exit code 0.
- `git diff --check -- integrations/provider-bridge/ai_bridge/proxy.py integrations/provider-bridge/ai_bridge/responses_api.py integrations/provider-bridge/tests/test_proxy.py` — **PASS**, exit code 0.
- Revisão independente adversarial no diff após a correção — nenhum achado crítico ou alto remanescente. A revisão não executou testes; sua validação dinâmica é a suíte acima reproduzida pelo integrador.

Os testes usam fixtures/mocks locais. Não houve chamada a provedor, autenticação externa ou teste de streaming com upstream real. Portanto, o fluxo real ponta a ponta permanece **NOT_VERIFIED**. O CI verde no SHA `bb40a734db50d7871ccd8f20e4593396f8b1353e` cobre o código anterior a esta mudança; esta mudança precisa de novo CI.

## Resultado e estado do requisito

Esta fatia demonstra a tradução incremental, estados terminais e limpeza com fixtures locais. Ela não prova a operação real por provedor, streaming de tool calls, todos os protocolos upstream, nem o inventário completo das funções dos três projetos. `H14` permanece `NOT_VERIFIED` e bloqueante até a reconciliação atômica G00 e a homologação mais ampla.

## Rollback

Reverter somente a alteração de `proxy.py`, `responses_api.py` e seus testes restaura o comportamento anterior, que aguarda a resposta Chat completa antes de construir SSE Responses. O passthrough nativo Responses e as chamadas não streaming não dependem desta alteração.
