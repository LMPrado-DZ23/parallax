# ROUTE-01 — evidência local parcial de roteamento — 2026-12-21

## Estado e proveniência

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
- Branch: `codex/v41-parallax-integration`
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (a árvore está modificada; esse SHA não representa o conteúdo atual dos arquivos abaixo).
- Matriz canônica V4.1: 132 linhas de dados, 132 IDs únicos, SHA-256 `03cfd5a2ebf4bb935a7ae97ecc014f2b96ff232aebf6b593e2eba8803c959704`. ROUTE-01 permanece `NOT_VERIFIED` e `PENDENTE_G00`.
- Hashes dos arquivos relevantes no worktree:
  - `src/main/dz23-acp-adaptive-route.ts`: `9712FCD290B6926B47AE3FCFD10A1A78A6DDC6BC0F592E397DD8F1D988C6E9FA`
  - `src/main/dz23-acp-adaptive-route.test.ts`: `A166FD0EC824BFECC16720FC19CB2EF10D0CE169CE28A3DA7E3AA9AFDD34D046`
  - `src/main/index.ts`: `63CA3B95B9954EBB7C9B7A90E1A0545DE2BDBD240BABBA324CDF44A9BF663E34`
  - `integrations/agents-runtime/src/routing-complexity.js`: `14F7577251F88DDCCA71020A1C81FDF8F1947DAD7B83E559E83F204C22AC0976`
  - `integrations/agents-runtime/src/mission-dag.js`: `D99E5C24A4374B138865FE6F1E135B7D238229488AFC11E1A71699D93CC15081`

## Execução local

- `rtk npm test -- --run --maxWorkers=4 src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-mission-request.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-mission-runtime-session.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts integrations/agents-runtime/test/routing-complexity.test.js integrations/agents-runtime/test/mission-complexity-signals.test.js integrations/agents-runtime/test/inference-routing-delegate.test.js` — PASS, exit 0; Vitest executou 7 arquivos TypeScript e 83 testes. Três arquivos JavaScript listados não são coletados por este runner.
- `node --test test/routing-complexity.test.js test/mission-complexity-signals.test.js test/inference-routing-delegate.test.js` (cwd `integrations/agents-runtime`) — PASS, exit 0; 23 testes, 0 falhas.
- `rtk npm run typecheck` — PASS, exit 0 (app, node e MCP), executado imediatamente após a correção de ordenação do pool adaptativo.
- `git diff --check` nos arquivos da correção e neste artefato — PASS, exit 0.

## Critérios cobertos por evidência local

- Classificador puro aplica pesos e limites documentados, força nível conservador para sinal ausente/inválido, risco alto e truncamento: coberto pelos 23 testes Node, incluindo fronteiras 2/3, 6/7 e 14/15 e todos os sete sinais ausentes/inválidos.
- Seleção pura filtra capacidade, nível, protocolo, autorização/disponibilidade declaradas e teto/custo: coberto por testes de política, com preços artificiais.
- Empate por ID ordinal e permutação de candidatos: coberto na política geral; a rota ACP também recebeu regressão que prova resultado/exclusões invariantes à ordem do pool.
- Isolamento de alvo e contexto do auditor de inferência: coberto por teste do delegate que verifica exclusão do executor e omissão de respostas anteriores. Isso não comprova identidade real nem chamada a dois provedores.
- Binding persistido de IDs de perfil e hash da decisão ACP, contrato MCP e plano fechado da sessão: coberto por testes locais com mocks/fakes.

## Lacunas que mantêm ROUTE-01 NOT_VERIFIED

- Não houve sessão real com provedor/modelo ou CLI; não se verificaram identidade do modelo nem faturamento. ACP usa dados de identidade e custo declarados, e `reviewerIndependence` permanece `declared_distinct_only`.
- Não há prova nesta execução de auditor ACP recebendo contexto isolado com identidade de modelo comprovadamente distinta, nem de execução efetiva da rota selecionada do processo principal até CLI.
- Escalada automática após falha válida/sem efeito e bloqueio após efeito incerto não foram percorridos como cenário ponta a ponta nesta evidência.
- Não foi provado em uma única sessão o tratamento conjunto de API/OAuth e ACP com autoridades e credenciais separadas; testes por subsistema não bastam para a integração exigida.
- Sem auditor independente atual: a tentativa de delegação read-only foi recusada pelo limite de threads ativas.
- ROUTE-01 depende de G00/G01/G02/G05/G07/G08/G09 e exige rotas reais para homologação; nenhuma evidência parcial aqui satisfaz o critério completo ou autoriza alterar seu status.

## Resultado

**PARTIAL — componentes locais de classificação, seleção, persistência e contrato testados; ROUTE-01 permanece NOT_VERIFIED.** Sem chamadas pagas, alteração da matriz, commit ou push.

## Revisão independente ACP atual e reteste de expiração — 2026-12-21

- Auditor independente read-only `Curie the 3rd` rastreou a rota desde UI/MCP até `performDz23AcpMission`, binding e `taskProfiles`. Conclusão: parcial, não aprova ROUTE-01; custos/modelos ACP permanecem declarados, escalada da missão ACP não demonstrada e diversidade real/isolamento do contexto não provados. A revisão não usou serviço/provedor externo.
- O parecer levantou como hipótese que `validUntil` expirado talvez não fosse excluído. A inspeção confirmou que `routeAcpProfile()` valida o prazo por meio de `costEvidence.validUntil`; o teste genérico já cobria isso. Adicionei regressão específica ACP que passa validade expirada para executor e revisor e exige falha fechada em ambos.
- `rtk npm test -- --run --maxWorkers=4 src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-profile-routing.test.ts src/main/dz23-acp-routing-metadata.test.ts src/main/dz23-acp-mission-request.test.ts src/main/dz23-acp-mission-bindings.test.ts` — PASS, exit 0, 5 arquivos, 43 testes.
- `rtk npm run typecheck` — PASS, exit 0 (app, node, MCP).
- `git diff --check -- src/main/dz23-acp-adaptive-route.test.ts` — PASS, exit 0.
- Revisão independente reporta a ausência de escalada automática no fluxo ACP e não encontrou prova do contexto inicial isolado do auditor nessa rota. Testes do runtime de inferência sobre exclusão de alvo/contexto não demonstram o fluxo ACP. Estas lacunas continuam abertas.
- ROUTE-01 permanece `NOT_VERIFIED`; a evidência não é experiência de modelo/CLI real e não prova identidade nem billing.

## Escalada ACP limitada — implementação local e regressões — 2026-12-21

### Alterações neste bloco

- `src/main/dz23-acp-adaptive-route.ts` seleciona fallback opcional apenas quando a declaração oferece teto de complexidade superior ao executor primário; auditor é distinto dos dois. O fallback é removido quando o custo máximo declarado (primário + fallback + auditor) ultrapassa USD 0,10.
- `src/main/index.ts` mostra fallback, limite de uma tentativa e custo máximo no consentimento; revalida a rota depois do consentimento, resolve os três perfis, preserva o fallback no binding e envia ao runtime o mapa `execute: [primário, fallback]`.
- `src/main/dz23-acp-mission-bindings.ts` grava versão 3 do armazenamento, lê formatos anteriores e inclui o perfil fallback na validação e nas referências de perfil.
- `integrations/agents-runtime/src/acp-runtime-composition.js` seleciona o slot autorizado pelo número de tentativa e bloqueia tentativa sem perfil mapeado ou auditor igual ao executor/fallback.
- `integrations/agents-runtime/src/acp-mission-executor.js` tenta o fallback uma vez somente após falha de runtime/isolation/staging explicitamente marcada `effects: none` antes de lançamento. Falhas após lançamento, resultado incerto e cancelamento não fazem retry. O resultado carrega a evidência sanitizada da escalada.
- `integrations/agents-runtime/src/mission-dag.js` valida e persiste essa evidência no estado da tarefa, e encaminha o número da tentativa ao executor ACP.

### Verificações executadas

- `npm exec vitest run src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-runtime.test.ts` — PASS, exit 0; 3 arquivos, 31 testes.
- `node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js integrations/agents-runtime/test/mission-manager-acp-executor.test.js` — PASS, exit 0; 41 testes.
- `npm exec tsc -- --noEmit --pretty false` — PASS, exit 0.
- `git diff --check` — PASS, exit 0; avisos de normalização CRLF preexistentes continuam presentes.

Testes de escalada usam doubles e perfis de fixture. Não houve CLI/provedor real, container Docker real, cobrança ou prova de identidade do modelo; os preços/limites são declarações locais. A revisão cobre falha pré-lançamento sem efeito e bloqueio de retry após prompt incerto, mas não homologa o ciclo em ambiente real. ROUTE-01 continua `NOT_VERIFIED`; a matriz V4.1 permanece inalterada.

### Estado de revisão e publicação

A implementação foi feita neste checkout, sem commit, push, chamada paga ou modificação da matriz. Ainda precisa de revisão independente adversarial e teste do fluxo integrado da aplicação/runtime. O resultado desta seção não transforma a recomendação OpenHands em dependência: Agent Server não foi integrado.

## Revisión adversarial y binding de decisión — 2026-12-21

La primera lectura independiente detectó que el estado de escalada no llevaba el fingerprint del binding y que una versión intermedia había tocado el retry del DAG genérico. Se corrigió el diseño antes de aceptar esta fatia: se eliminó el retry genérico; el fallback ahora acontece una sola vez dentro del adaptador ACP, con allowlist de cuatro fallhas pré-lançamento y `effects: none`, tentativa original igual a 1, fallback diferente e fingerprint SHA-256 obrigatório. Resultado incerto, cancelamento, limpeza falha e erros depois de lançamento não entram no fallback. O fallback recebe correlation `attempt_id` próprio.

O binding adaptativo persistido inclui `routing_decision_sha256`; a sessão propaga esse fingerprint ao processo ACP; a evidência estruturada de fallback persiste o mesmo hash, os dois perfis, o código pré-lançamento e o attempt ID de fallback. O runtime rejeita listas de perfis com mais de dois IDs, fallback sem fingerprint ou `max_attempts` maior do que os candidatos vinculados. Formatos manuais continuam com um perfil e uma tentativa.

A segunda leitura independente do diff mais recente foi solicitada e está pendente neste checkpoint; a primeira leitura não foi tratada como aprovação.

Verificação repetida após o binding e a evidência estruturada:
- `npm exec tsc -- --noEmit --pretty false` — PASS, exit 0.
- `node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js integrations/agents-runtime/test/mission-manager-acp-executor.test.js` — PASS, exit 0, 42 testes.
- `npm exec vitest run src/main/dz23-acp-adaptive-route.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-runtime.test.ts` — PASS, exit 0, 3 arquivos, 31 testes.
- `git diff --check` — PASS, exit 0, com avisos CRLF preexistentes fora desta fatia.

Ainda não executamos um processo ACP real/CLI autenticada, Docker de produção, cobrança ou verificação de identidade real. A matriz segue sem alteração e ROUTE-01 permanece `NOT_VERIFIED`; G00/G01 e homologação integrada não foram satisfeitos por estes testes unitários.

## Verificação final da integridade da evidência de fallback — 2026-12-21

- Revisão independente identificou que o DAG precisava conferir os perfis e o fingerprint da evidência contra o vínculo autorizado exato, inclusive durante recuperação.
- A composição ACP passou a expor ao DAG um validador confiável que resolve os perfis 1/2 pela lista main-process-bound e exige igualdade com `primary_profile_id`, `fallback_profile_id`, `route_decision_sha256` e `fallback_attempt_id`.
- O DAG exige esse validador ao aceitar evidência nova e ao carregar evidência persistida. Evidência sem validador ou divergente falha fechada antes de ser aceita.
- Testes incluídos: aceitação de vínculo exato; rejeição de perfil e hash adulterados; rejeição pela camada DAG de evidência que falha no vínculo autorizado.
- `npm test -- --test-reporter=spec test/acp-mission-executor.test.js test/acp-runtime-composition.test.js test/mission-manager-acp-executor.test.js test/mission-acp-dispatch.test.js` (em `integrations/agents-runtime`) — PASS, exit 0, 52 testes, 0 falhas, 0 ignorados, executado após esta correção.
- `npm test` (suíte completa do runtime) — PASS, exit 0, 1058 testes, 1028 aprovados, 0 falhas, 30 ignorados por condições de plataforma/ambiente. Executado antes da correção final de validação; não conta como regressão integral pós-correção.
- `npm test -- --maxWorkers=4` (suíte completa Parallax/Vitest) — PASS, exit 0, 63 arquivos, 547 aprovados, 1 ignorado; executada antes da correção final, que alterou somente JS/testes do runtime.
- A segunda revisão independente da correção está pendente. Nenhum provedor/CLI real, API/OAuth, custo, publicação ou alteração da matriz foi utilizado.
- A matriz canônica mantém 132 IDs únicos, todos `NOT_VERIFIED`; ROUTE-01 permanece `NOT_VERIFIED`. Testes locais não completam o gate de rota real, nem G00/G01/G05/G07/G08/G09/G11.

### Parecer independente final sobre vínculo da rota — 2026-12-21

- Revisor distinto do implementador inspecionou a correção atual e confirmou: perfil primário/fallback são comparados ao mapa confiável da tarefa; fingerprint é comparado ao vinculado; fallback attempt ID é comparado ao attempt ID pai.
- O DAG chama o validador antes de aceitar evidência nova e durante reconstrução de estado persistido. A revisão não encontrou outra falha concreta neste escopo.
- Comando independente: `node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/acp-runtime-composition.test.js integrations/agents-runtime/test/mission-manager-acp-executor.test.js integrations/agents-runtime/test/mission-acp-dispatch.test.js` — PASS, 52 testes, 0 falhas, sem provedores externos e sem edição do revisor.
- A aprovação cobre somente o vínculo da evidência local, não execução real ACP/CLI, custo, identidade externa ou ROUTE-01 integral.
