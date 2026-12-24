# ROUTE-01 — primitivo determinístico inicial — 2026-12-20

## Identidade e escopo

- Repositório: checkout local Parallax.
- Branch: `codex/v41-parallax-integration`.
- HEAD de base: `8d431417d46bc350cce8addaf9552b6593a90d49`; alterações locais não commitadas continuam fora desse SHA.
- Matriz canônica: 132 requisitos, 132 IDs únicos, 36 colunas; todos `NOT_VERIFIED`. `ROUTE-01` é MUST.
- Não houve chamada de provedor, OAuth, API paga, CLI de agente ou acesso externo.

## Implementação neste bloco

- `integrations/agents-runtime/src/routing-complexity.js` adiciona `classifyComplexity` e `selectLeastCostCandidate` sem efeitos colaterais.
- Sinais numéricos: `steps`, `toolCalls`, `filesTouched`, `constraints`, `dependencies`, `ambiguity`, `priorFailures`; pesos atuais 1, 2, 1, 1, 2, 2 e 3. Faixas: nível 1 até score 2; nível 2 até 6; nível 3 até 14; nível 4 a partir de 15. Flags de alto risco reconhecidas forçam nível 4. Campo dimensional ausente/inválido não pode classificar abaixo de nível 2. Lista de risco truncada acima de 64 força nível 4.
- O seletor exige classe (`inference` ou `agent`), capacidade, nível suportado, protocolo, autenticação/isenção declarada, autorização, disponibilidade, custo numérico conhecido em USD por dispatch e fonte aceita. Custo desconhecido ou acima do teto exclui o candidato. Empates são resolvidos por ID ordinal do candidato, independente da ordem de descoberta.
- Estes pesos/limiares são política determinística inicial, não calibração estatística de qualidade de modelos. O classificador não concede permissão.

## Testes executados

- `node --test test/routing-complexity.test.js` em `integrations/agents-runtime`: **PASS**, 8 testes, 0 falhas, 0 cancelados, 0 ignorados; exit code 0; 170,57 ms na execução registrada.
- `node --test test/routing-complexity.test.js test/routing.test.js`: **PASS**, 17 testes, 0 falhas, 0 cancelados, 0 ignorados; exit code 0; duração agregada 29.022,90 ms.
- Baseline anterior à integração: `rtk test node --test test/routing.test.js test/acp-runtime-composition.test.js test/structured-output-escalation.test.js test/roadmap-420.test.js`: **PASS**, fail 0, cancelled 0, skipped 0; exit code 0; duração agregada 96.365 s. A saída comprimida não informou a contagem total.
- `git diff --check`: exit code 0, com avisos de conversão CRLF/LF em arquivos já modificados do checkout; nenhum erro de whitespace.

## Hashes

- `routing-complexity.js`: SHA-256 `9B441ECD04C81B9B71B68EE2680EF52F323AF889D02F2022F2B4D25D19FC83D4`.
- `routing-complexity.test.js`: SHA-256 `8C812838D59082C708B9DE4A2877E6FEE7CD3EB9E6DCC10E358962AF1B841733`.

## Limitações que mantêm ROUTE-01 NOT_VERIFIED

- O primitivo ainda não foi ligado ao dispatcher de inferência API/OAuth nem à seleção de perfis ACP CLI.
- Não existem, neste bloco, resultados de roteamento de tarefa real ou por cada adaptador.
- Não foram implementados aqui os gatilhos/limite cumulativo de escalada, cancelamento/reconciliação de efeitos incertos ou separação de contexto/identidade do auditor independente.
- Os testes validam lógica pura, não proveniência real dos campos `authenticated`, `authorized`, `available`, capacidades, níveis e custo que os adaptadores deverão fornecer.
- A seleção ACP requer custo/proveniência declarados e conhecidos; custo de assinatura CLI não deve ser presumido zero.
- Revisão independente anterior apontou limitações da versão inicial. As correções de dados ausentes, truncamento de risco, unidade/fontes de custo e desempate foram feitas; a revisão da versão atual segue pendente.
- Nenhum requisito da matriz foi promovido. Progresso funcional permanece `0/132`.

## Atualização — integração local de inferência e revisão — 2026-12-20

- O seletor agora é chamado pelo despacho automático de inferência quando há mapa de capacidades configurado. Só considera modelos com nível declarado para o tipo da tarefa, candidato presente em `availableTargets`, autenticação de inferência verificada para cloud, preço conhecido e fonte de custo reconhecida. Custo por assinatura e local é tratado como marginal zero; isso não prova custo operacional total zero.
- Sem `DZ23_MAX_CALL_COST_USD`, a seleção adaptativa impõe teto marginal de USD 0 por despacho. Um custo positivo exige teto por chamada explícito; o `BudgetLedger` continua aplicando suas próprias regras, incluindo limite agregado para preços positivos. Configuração de preço não autoriza cobrança por si só.
- O comando `routing_explain` aceita os mesmos `prompt`/`goal` e usa a mesma estimativa compartilhada de tokens para exibir uma escolha dry-run; teste com prompt longo compara seleção reportada com o alvo efetivamente despachado. A estimativa é heurística (`ceil(caracteres/4)+1500`, antes do contexto final), não contagem exata de tokens.
- O contrato de ferramentas MCP agora declara `complexity_signals` para `delegate` e `routing_explain`; um teste de schema confere limites, ausência de propriedades extras e campo `complexity_route`. Isto verifica o schema publicado pelo builder, não uma chamada end-to-end do transporte MCP.
- O evento de auditoria registra tipo, nível, alvo, custo e fonte, sem guardar sinais brutos. O failover reutiliza somente os candidatos que passaram pela seleção inicial, ordenados por custo crescente; o BudgetLedger faz admissão por despacho.

### Evidência atualizada

- `rtk bypass node --test test/inference-routing-config.test.js test/inference-routing-delegate.test.js test/inference-routing-explain.test.js test/inference-routing-mcp-schema.test.js test/routing-complexity.test.js` em `integrations/agents-runtime`: **PASS**, 16 testes, 0 falhas/cancelamentos/ignorados, exit code 0, duração 5.153 ms.
- Revisão independente read-only do estado posterior às correções: sem achados críticos/altos; H1 (teto ausente) resolvido; M1 (estimativa distinta) resolvido em código. Revisor observou ausência inicial de paridade em prompt longo; foi acrescentado teste de paridade e a suíte acima passou depois disso. Revisão não exercitou provedores.
- `git diff --check`: exit code 0. Git emitiu apenas avisos existentes de normalização CRLF/LF em arquivos modificados.
- `npm run typecheck` no repositório Parallax (`tsc` em `tsconfig.json`, `tsconfig.node.json`, `tsconfig.mcp.json`): **PASS**, exit code 0, sem erros.
- `npm run lint`: **PASS**, exit code 0.
- `npm test` no repositório Parallax: **PASS**, 60 arquivos de teste passaram; 518 testes passaram, 1 ignorado, 0 falharam; exit code 0; duração 71,27 s. O relatório de Vitest estimou pelo menos 7,2 s de sobrecusto por isolamento de 60 workers; não alterei a configuração de concorrência nesta fatia.
- Testes focados ACP já existentes (`node --test test/acp-runtime-composition.test.js test/acp-mission-executor.test.js test/mission-manager-acp-executor.test.js`): **PASS**, 34 testes, 0 falhas/cancelamentos/ignorados, exit code 0.
- SHA-256 atuais: `routing-complexity.js` `A887763624083F71FA90D450C574731B4F132AD922BF8DF368D861E2C819F6B4`; `delegate.js` `1313BE4A4931A8C88714FC1408FFC851C74ACACB38740FEE47A721232E708E6B`; `insight-tools.js` `C62C785F2BE5B197E90005CC7FBACF80566B98773CAC26BEE9BD67218483234F`; `tools.js` `0CC484B92827835B44D5161C344F0920513DEC7F746F321986792F2F81E4F5C6`.

### Limites restantes

- Integração API/OAuth real não foi exercitada; nenhum provedor foi chamado. Cloud sem verificação anterior é excluído.
- ACP/CLI ainda não usa este seletor. Catálogo de perfil ACP continua com escolha explícita de executor/revisor; custos de assinatura não são presumidos como zero.
- Não há teste real do failover adaptativo entre dois destinos, nem prova de revogação de autorização concorrente entre seleção e despacho. O fallback atual parte do snapshot de `availableTargets`; não representa uma revalidação transacional de cooldown/quota.
- Não há escalada adaptativa automática por falha de qualidade, nem evidência de política calibrada; há apenas os mecanismos antigos de escalada e declarações de níveis do operador. Cancelamento, efeito incerto e auditoria independente em CLI não foram integrados a este seletor.
- Nenhum requisito da matriz foi promovido: `ROUTE-01` permanece `NOT_VERIFIED`, matriz permanece `0/132`.

### Revalidação das fronteiras ponderadas — 2026-12-21

- Acrescentei ao `test/routing-complexity.test.js` casos explícitos para scores 2/3, 6/7 e 14/15 usando `toolCalls`, `dependencies` e `priorFailures`, além dos limites já cobertos por `steps`.
- `node --test test/routing-complexity.test.js` em `integrations/agents-runtime`: **PASS**, 10 testes, 0 falhas/cancelamentos/ignorados, exit code 0, duração 132.982 ms.
- A primeira tentativa pelo `npm test` da raiz Parallax não descobriu esse teste Node porque o Vitest raiz inclui somente `src/**/*.test.ts`; não houve teste executado nessa tentativa. O comando Node acima é o runner correto para este pacote integrado.
- Esta é cobertura de unidade do classificador. Não comprova dados reais dos provedores, integração de roteamento ACP/CLI, execução API/OAuth, escalada completa nem revisão independente. `ROUTE-01` continua `NOT_VERIFIED`; sem promoção da matriz.
- `npm test` no pacote integrado `integrations/agents-runtime` (Node `--test`): **PASS**, 1,061 tests, 1,031 passed, 30 skipped, 0 failed/cancelled, exit code 0, duration 280,529.6669 ms. Os skips reportam requisitos de add-on nativo Windows e condições de runtime; PASS da suíte não transforma esses cenários em verificados.
- O comando amplo comprova regressão automatizada do pacote sob fixtures e ambientes simulados onde indicado; não comprova execução real de todas as CLIs/provedores, diálogo nativo, auditoria independente ou paridade integral dos três repositórios. `ROUTE-01` continua `NOT_VERIFIED`; sem promoção da matriz.
