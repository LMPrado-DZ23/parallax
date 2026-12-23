# G00 — reconciliação funcional do delta ativo de missão DZ23

Data: 2026-12-23. Escopo: comparar onze divergências por bytes do worktree ativo do proprietário com a integração Parallax. Esta nota é evidência local de reconciliação funcional, não aprovação de requisito V4.1.

## Proveniência

- Worktree de origem DZ23: `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`, branch `codex/goal-v3.1-g03`, base `2a2c8085b7e41a52154f54d48647158780845191`.
- Destino: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, base da comparação `6b68343856007b3b08ad3a166423cbedeb216657`.
- SHA-256 do `src/mission-manager.js` ativo: `23DC63BF514425BEB3E961DCB5B866522A00ED2DB4DD05E6167A27F7E8F95531`.
- SHA-256 do `integrations/agents-runtime/src/mission-manager.js`: `B20FD54FB5E4B04CBE1B76E373860C5AA2D2D5658293DBCA0ED4702E26A00E54`.
- SHA-256 do `test/mission-manager-acp-executor.test.js` ativo: `476C4CCAE5C258B37299FC134E60CA97ED9605336A3CFB5C5A3A4139BC4CEFCA`.
- SHA-256 do teste integrado: `70B2C2986DAAE366FE259E1B14A9E4C29B727273B29A14B60EE728875097E387`.
- SHA-256 de `src/cli-providers.js` ativo/integrado: `25E9B8ACC39500CFCABA1FD9159B6F23B32C8D7577406A2CFAF5F3119817881F` / `2EB5C8E90936E83B50E0EBDD02B98EEFB22981E4142F5B687E408F011194B239`.
- SHA-256 de `test/cli-process.test.js` ativo/integrado: `46AF90EA818B35D6FFD0D9573705D5E01BD3E43DA17E76D9E71B086593E66D46` / `BD8A8DB4039A2D8F483E599EEE27136F66A3A6288C5B521400B16A76E39C31EF`.
- SHA-256 de `src/mission-dag.js` ativo/integrado: `09C5DB9B7FF5D548B2B832041DA297C8BA795777C53B4B450671F99FD313072F` / `A7C18853BF0C0D0D54331DE1B3C871724DCD2CA48C337942F2225B6DE92713B8`.
- SHA-256 de `test/mission-acp-dispatch.test.js` ativo/integrado: `DBFB2C8859D3BA6C171FB4115C6DC7034BAD292DF9D684DE91ECDAE4A3F32281` / `4C4D1F04C4B684485CB9A61952EBB717BECE79A1711C909DEC5E32D93589C984`.
- SHA-256 de `src/mcp.js` ativo/integrado: `9A56A64BC11C76477E51DF5F1990AD40B0BEF7AE83677584C8134EC17B759EE2` / `0170CE3190D485D80D747F0F074B6DDB198171A60854993B3A101AC69171DF49`.
- SHA-256 de `test/audit-410-missions.test.js` ativo/integrado: `27C930B66DD0E731474E39FBD2FBBE0AF2A209BB843306DFC5EB4CD16AAEC351` / `66477AB6E1A2C1371F506DB2E7F82CFBEB4F723789CB808CF49C1F33E99F391A`.
- SHA-256 de `src/sandbox.js` ativo e seu módulo integrado `sandbox-docker.js`: `D5FFDB80D823D388DD75EBBA3C6C98955A3C71063307A4E3DCF24C52DB074FC2` / `B41A38BB618FFA1608BE6209CC9E18753F1D26DB7E9F8183C7695A410C321014`.
- SHA-256 de `src/tools.js` ativo/integrado: `D14009F14A052C9C013A55338F2DE4A5D420BD526EAEF873D13D1B505F8677DE` / `B69E9074B7BBC64928264D835FB3210F82B95B85E1F0AA61C6289057BC5ED778`.
- SHA-256 de `test/helpers-410.js` ativo/integrado: `A41C237B4A43E17619E35F44E8C92D07F09902D514F3FFF43659E6979985EE70` / `F8143698368306CA94E5AFC4EC3D66D1AACA5111E8FD9FB30B8ABD1F706EF07E`.
- SHA-256 de `src/acp-mission-executor.js` ativo/integrado: `7608A2A93DED7DF9FCB44BADF7F9947220FF8B067D78FB5ABF09016BB1E53DB7` / `3858347216B4EA18C95FF6C887E2C4418D9F65681CEE5831B91A94EFFA1D9921`.
- SHA-256 de `test/acp-mission-executor.test.js` ativo/integrado: `0CB3FAF02D998FE17B387DE5DD7AF2302BE88C17ED097C9D34BB54596C88A661` / `056FF238676F13B1E443BE40A00428080B637C5F4FC7BACF9157D17AC88FDF4E`.

## Reconciliação

| Caminho divergente | Mudança observada no worktree ativo | Correspondência no Parallax | Estado e limite |
|---|---|---|---|
| `src/mission-manager.js` | Passa o `acpExecutor` ao DAG, preserva `failed_nodes` e o estado do DAG após resultado incerto. | `integrations/agents-runtime/src/mission-manager.js` passa executor ACP e CLI, persiste/resume estado do DAG e conserva nós incertos; `mission-cancellation.js` e os checkpoints do DAG dão suporte ao ciclo. | `FUNCTIONALLY_COVERED_LOCALLY` para essas mudanças observadas. O arquivo integrado tem desenho mais amplo; a comparação não afirma equivalência de todo o runtime. |
| `test/mission-manager-acp-executor.test.js` | Tem quatro casos: despacho ACP, fail-closed sem executor, preservação de dispatch normal e cancelamento aguardando limpeza ACP. | Os quatro nomes/casos também existem no teste integrado, que contém 15 casos no total e acrescenta prova de fallback durável, recuperação sem redrive inseguro, CLI reviewer e shutdown/liquidação. | `COVERED_BY_TARGET_TESTS` para os quatro casos observados. O teste adicional do alvo não substitui chamadas a contas CLI ou provedores reais. |
| `src/cli-providers.js` | Limita stdout por bytes, cancela via finalizador de árvore de processos e preserva a pasta temporária quando a limpeza não pode ser confirmada. | `integrations/agents-runtime/src/cli-providers.js` e `process-tree.js` aplicam limite de saída, resultado explícito de limpeza, espera pelo encerramento e erro sem alegar limpeza quando a árvore continua incerta. | `FUNCTIONALLY_COVERED_LOCALLY` para esses comportamentos observados; não comprova que cada CLI de fornecedor aceita a mesma semântica de cancelamento. |
| `test/cli-process.test.js` | Tem três casos de limite de stdout, cancelamento com limpeza confirmada e limpeza não confirmada. | Os três casos aparecem no teste integrado; o alvo ainda contém a verificação Windows de falha fechada sem addon de contenção. | `COVERED_BY_TARGET_TESTS` para os três casos encontrados na origem. São processos Node locais em fixtures, não execuções autenticadas de CLIs de IA. |
| `src/mission-dag.js` | Roteia um nó `executor: 'acp'` somente ao executor ACP injetado, falha fechado quando ausente/erro, e registra resultado incerto sem chamar delegate como fallback. | O runtime integrado mantém esses mesmos ramos ACP e também suporta executor CLI separado; dispatch normal continua em `router.delegate`. | `FUNCTIONALLY_COVERED_LOCALLY` para os contratos ACP observados. O suporte CLI adicional é independente e não amplia o que foi comprovado sobre fornecedor real. |
| `test/mission-acp-dispatch.test.js` | Tem quatro casos: executor ACP explícito, erro sem fallback, resultado incerto sem retry em delegate, e nó default usando delegate. | Os quatro casos estão presentes no teste integrado, que tem 19 casos e acrescenta dispatch/revisão CLI, consentimento de evidência, proposta staged e auditoria de inferência. | `COVERED_BY_TARGET_TESTS` para os quatro casos observados; restante da suite cobre funcionalidades adicionais do alvo. |
| `src/mcp.js` | Injeta `acpExecutor` na composição de `missionStart`/`missionResume` sem retirar lease e guard. | O runtime integrado passa ACP e CLI injetados à missão; `mcp-acp-dispatch.test.js` prova seleção ACP explícita e fail-closed no handler MCP. | `FUNCTIONALLY_COVERED_LOCALLY` para despacho ACP sob fixture; não foi usado cliente MCP externo. |
| `test/audit-410-missions.test.js` | Aumenta deadline e espera nos casos de estagnação e resume concorrente para evitar confundir lentidão de runner com comportamento da missão. | O teste integrado contém os mesmos casos comportamentais e passou em 42/42; a ampliação de tolerância da fixture ativa não foi copiada literalmente. | `COVERED_BY_TARGET_TESTS` para os casos observados; estabilidade em cargas diferentes continua sujeita à suíte CI. |
| `src/sandbox.js` | Aplica limite de 3 s aos comandos auxiliares `docker kill` e ao cancelamento das árvores Docker/producer. | O Parallax separou o código em `integrations/agents-runtime/src/sandbox-docker.js`; esse módulo contém o mesmo `DOCKER_CLEANUP_PROCESS_TIMEOUT_MS = 3_000` e usa-o nos mesmos caminhos. | `FUNCTIONALLY_COVERED_STATICALLY`; a suíte existente testa timeouts/falhas do cleanup helper, mas não executa daemon Docker real. |
| `src/tools.js` | Adiciona `executor: 'acp'` ao schema de nós DAG e define falha fechada sem executor confiável. | O Parallax mantém `acp` e acrescenta `cli` para reviewer com `cli_id`; a validação de identidade e os caminhos de ausência/erro estão nos testes MCP/DAG focados. | `FUNCTIONALLY_COVERED_LOCALLY` para o contrato ACP da origem; o CLI extra é coberto por testes locais, sem login real. |
| `test/helpers-410.js` | Permite injetar `acpExecutor` no helper de testes MCP. | O helper integrado injeta ACP e CLI opcionalmente e os testes de MCP/DAG exercitam esses ramos. | `TEST_HARNESS_COVERED`; é infraestrutura de teste, não requisito de produto independente. |
| `src/acp-mission-executor.js` | Implementa `READ_ONLY_REVIEW`, valida entrada/runtime e exige cancelamento/limpeza confirmados sem retry ambíguo. | O executor ACP integrado conserva essas garantias e também suporta execução staged, revisão de baseline/proposta, auditoria independente e escalada após falha pré-efeito verificada. | `FUNCTIONALLY_COVERED_LOCALLY` para o fluxo de revisão da origem; o destino tem escopo adicional. Não prova confinamento real em todas as plataformas/provedores. |
| `test/acp-mission-executor.test.js` | Adiciona 17 testes para validação, isolamento, cancelamento, cleanup e contrato DAG. | Os casos equivalentes aparecem na suite integrada, que passou 28/28 e adiciona filesystem staged, mapeamento de workspace, limpeza e escalada. Os dois casos de deadline do alvo usam orçamento da tarefa com deadline mais longo, evitando a entrada inválida 300 ms = 300 ms observada no teste ativo. | `COVERED_BY_TARGET_TESTS` para os contratos observados; não houve execução ACP autenticada real. |

Esses treze caminhos continuam `DIVERGED` no inventário de hashes. A classificação acima é semântica e restrita às mudanças listadas; não altera a matriz. Nenhum estado `NOT_VERIFIED` foi promovido.

### Dois caminhos restantes fora da tabela de 13 linhas

- `src/server.js`: o delta ativo valida e injeta `acpExecutor` confiável no handler MCP e nas dependências do worker. O destino faz isso e também compõe `cliExecutor` e ACP por perfis em `integrations/agents-runtime/src/server.js:28-30,102-105,131`. SHA-256 do arquivo ativo: `305EF86176E20F75C5A92AB7FCCAB07E22D95D5EE1BC8990BC909FA7C2D1C117`; SHA-256 do destino: `4362615C7A965FBAD7EB2ADFF7F961CC9256C729CD75615C214251A9C98E229A`. Os hashes divergem porque o destino agrega funções adicionais.
- `docs/GOAL_PROGRESS_STATUS.md`: são 305 linhas de diário V3.1/V3.2 com checkpoints ACP/testes de 2026-12-16, não código de produto. SHA-256 da versão ativa preservada: `ECC2F90F505D0F48703C81372D3E21C5A29AA3F98C3DB76F76EBF83A91F12183`. O crosswalk considera a matriz V4.1 a autoridade de estado atual e mantém o diário no worktree de origem, sem promover status históricos.
- Contagem reproduzível dos 16 caminhos byte-divergentes: 13 linhas da tabela acima + `PUBLIC_FILES.json` na seção de manifesto + `src/server.js` e `docs/GOAL_PROGRESS_STATUS.md` nesta seção. Quinze deltas de código/teste/manifesto têm comportamento correspondente no destino; o diário histórico recebe crosswalk, mas permanece no worktree de origem. Isso não equivale a aprovação de requisitos V4.1.

## Evidência executada

- `git diff -- src/mission-manager.js` no worktree ativo — mostra a passagem do executor ACP e a persistência/retorno do estado de falha do DAG; exit 0.
- Comparação dos nomes de `test(...)` entre origem ativa e alvo — os quatro casos ACP/cancelamento e os quatro casos ACP dispatch/default da origem estão presentes nos testes integrados; os alvos têm 15 e 19 casos, respectivamente.
- `node --test integrations/agents-runtime/test/mission-manager-acp-executor.test.js` no destino — 15 pass, 0 fail, 0 skipped; exit 0; sem chamadas a provedores.
- `node --test integrations/agents-runtime/test/cli-process.test.js` no destino — 4 pass, 0 fail, 0 skipped; exit 0. Os processos utilizados são fixtures locais via Node.
- `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js` no destino — 19 pass, 0 fail, 0 skipped; exit 0; sem chamadas a provedores.
- `node --test integrations/agents-runtime/test/mcp-acp-dispatch.test.js` no destino — 2 pass, 0 fail, 0 skipped; exit 0; confirma seleção ACP e fail-closed no handler MCP local.
- `node --test integrations/agents-runtime/test/audit-410-missions.test.js` no destino — 42 pass, 0 fail; exit 0; contraparte ativa DZ23 também passou 42/42. Não prova estabilidade sob qualquer carga.
- `node --test integrations/agents-runtime/test/acp-mission-executor.test.js` no destino — 28 pass, 0 fail, 0 skipped; exit 0; sem chamada externa.
- `node --test test/acp-runtime-composition.test.js test/mcp-acp-dispatch.test.js test/mission-manager-acp-executor.test.js` — 25 pass, 0 fail, 0 skipped; exit 0; valida composição e ciclo ACP/MCP/missão local.
- Inspeção de `sandbox-docker.js` e `cleanup-queue-timeout.test.js` — timeout de 3 s aplicado ao cleanup Docker; os testes existentes cobrem timeout e falha de confirmação via dependências fixture. Docker daemon real não foi exercitado.
- `gh run view 51356092061 --repo LMPrado-DZ23/parallax --json status,conclusion,jobs` — `completed/success`; quatro jobs verdes para `c942f9f506edd44e0621094a4e5d5ecdd5b9e538`, incluindo Windows Job Object.
- `gh run view 51358251639 --repo LMPrado-DZ23/parallax --json status,conclusion,jobs` — `completed/success`; quatro jobs verdes para `dde70202be7815585335d1d41e35f30098326945`, incluindo Windows Job Object.
- `gh run view 51359894671 --repo LMPrado-DZ23/parallax --json status,conclusion,jobs` — `completed/success`; quatro jobs verdes para `ad4968547cd5d555917477e98cfe9fc8c329aecf`, incluindo Windows Job Object.
- GitHub Actions run `51364587749` para `1fc16c186bc830398304961a72e73d196463bc77` — `completed/success`; quatro jobs verdes: Desktop application, Provider bridge, Agents runtime e Agents runtime (Windows Job Object). A anotação não bloqueante informa que `actions/setup-python@v5` solicita Node.js 20 e o runner atual o força para Node.js 24.
- Não foram executados CLIs autenticados nem OAuth/inferência real. A evidência é de código e testes locais/CI.

## Próximo estado de reconciliação

Do inventário de 16 divergências, quinze deltas de código/teste/manifesto receberam reconciliação funcional, estática ou por gate; o diário histórico foi crosswalked e permanece preservado na origem. A matriz externa V4.1 segue com 132 IDs únicos e 132 estados `NOT_VERIFIED`; o denominador atômico de progresso funcional não está aprovado, portanto esta evidência não promove progresso funcional.

## Reconciliação do manifesto público

- `node scripts/update-manifest.mjs` em `integrations/agents-runtime` regenerou `PUBLIC_FILES.json` para 443 arquivos permitidos. Incluiu `test/fixtures/dz23-v41-mcp-tool-contracts.json` e atualizou hashes de quatro arquivos rastreados que têm conteúdo próprio nesta integração. O fixture contém schemas de contrato MCP, sem credenciais.
- `npm run check:public` — `PUBLIC_FILES_AUDIT=PASS tracked=444 listed=443`; exit 0. `PUBLIC_FILES.json` é o único arquivo rastreado excluído da própria lista.
- `npm run check:release` — `RELEASE_CHECK=PASS version=4.4.1 files=443; no matched secret patterns`; exit 0.
- Isto reconcilia a divergência do manifesto. Não comprova paridade integral de origem, prontidão para release público ou conclusão de G00.

## Revisão independente de G00

- Auditor independente local Dalton revisou o estado do checkout em `8d978746338956a7f157bc2ac4bfcf1c8d763990` contra a matriz V4.1. Conclusão: **nenhuma das 132 linhas pode sair de `NOT_VERIFIED`** com a evidência disponível.
- G00 permanece aberto: não foi demonstrada reprodução em cópias limpas; o congelamento completo de fontes, worktrees, scripts, artefatos e binários ainda é parcial; a reconciliação integral função→requisito→teste não está fechada; e falta auditoria independente que congele/aprove a matriz.
- CI verde e testes focados provam somente os comandos/casos executados. Não provam, por si, G00 nem os critérios amplos de G01–G11. O checkout de integração contém artefatos não rastreados e um arquivo rastreado alterado que foram preservados; portanto, este diretório não é apresentado como cópia limpa.
- Decisão: manter todos os estados V4.1 como `NOT_VERIFIED`. Pareceres de DeepSeek e Qwen sobre o GOAL/Plano continuam pendentes; nenhum foi simulado ou usado como aprovação.
