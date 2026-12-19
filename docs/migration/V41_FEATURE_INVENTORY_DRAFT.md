# Parallax V4.1 — inventário inicial de funções (rascunho G00)

Status: INVENTORY_ONLY / NOT_VERIFIED. Este documento registra trilhas de inspeção a partir das árvores locais atuais. Caminho ou teste existente não prova paridade, integração, homologação ou comportamento real. Nenhuma função foi aprovada como coberta, removida ou equivalente. Não altera a matriz canônica nem seu denominador.

## Snapshots inspecionados

- Destino Parallax: `LMPrado-DZ23/parallax`, `origin/main` SHA `531cbf335d30c52bcfa5a916e218dae119d68a97`, worktree isolada `codex/v41-parallax-integration`.
- Origem DZ23: `LMPrado-DZ23/dz23-subagents-universal-mcp`, branch `codex/goal-v3.1-g03`, HEAD `2a2c8085b7e41a52154f54d48647158780845191`, com 39 caminhos staged/unstaged observados. A worktree foi preservada; não equivale ao clone limpo em `feat/qwen-review`.
- Origem AI Bridge: `LMPrado-DZ23/ai-bridge`, `main` SHA `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, árvore limpa. `git ls-files` não localizou `LICENSE`, `COPYING` ou `NOTICE`; estado de licença fica NOT_VERIFIED.
- Checkout Parallax antigo `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory` mantido intacto; App.tsx e Sidebar.tsx modificados e `IntegratedPanels.tsx` não rastreado ainda precisam de reconciliação funcional/visual.

## Adaptações de empacotamento do snapshot DZ23

O snapshot integrado conserva o código e os artefatos do upstream, com duas adaptações locais ainda pendentes de revisão: `src/constants.js` fixa a versão no SHA importado (`4.4.1`) para eliminar leitura de `package.json` por `import.meta.url` no bundle CommonJS; `src/native-workspace.js` mantém o override absoluto `DZ23_WORKSPACE_NATIVE_ADDON` e procura o addon nativo nos diretórios de recursos empacotados/desenvolvimento sem depender de `import.meta.url`. `electron-builder.yml` inclui e desempacota `.node` em `integrations/agents-runtime/native/prebuilds/**`. Não há prebuild nativo no snapshot local, portanto o carregamento instalado ainda está NOT_VERIFIED. O comando de verificação de hashes do snapshot deve permitir apenas estas adaptações identificadas e comparar todo o restante contra o SHA congelado.

## Funções Parallax (destino; localizar consumidores e critérios em seguida)

| Domínio | Pontos de entrada observados | Estado da paridade |
|---|---|---|
| Chat, comparação, grupos e prompts | `src/renderer/src/App.tsx`; componentes `ChatPane`, `CompareDialog`, `NewCompareDialog`, `ParticipantsBar`; `src/renderer/src/lib/engine.ts` | EXISTENTE NO DESTINO; comportamento e regressão a mapear |
| Provedores e inferência | `src/renderer/src/lib/providers/*`; `src/main/backend.ts`; `src/main/oauth.ts`; `src/main/chatgpt.ts` | EXISTENTE NO DESTINO; conectores precisam ser auditados por provedor |
| Execução por CLI | `src/main/cli-agents.ts`, `src/main/claude-code.ts` | EXISTENTE PARCIAL; descobrir contratos e perfis efetivamente aceitos |
| MCP, jobs de pergunta/grupo e configuração de provedores | `src/mcp/server.ts`, `jobs.ts`, `providers.ts`, `keypage.ts` | EXISTENTE NO DESTINO; comparar com contratos DX e AI Bridge |
| Serviço local HTTP | `src/server/local-server.ts`, `src/server/cli.ts` | EXISTENTE NO DESTINO; comparar escopo, autenticação, ciclo de vida e portas |
| Segurança e dados | `src/main/seal.ts`, `trust.ts`, `redact.ts`, `attachments.ts`, `system.ts` | EXISTENTE NO DESTINO; exigir análise de fronteiras e migração de dados |

## Funções DZ23 (origem; preservar integralmente)

| Domínio | Trilhas de código/testes observadas | Equivalência em Parallax |
|---|---|---|
| Orquestração, missão/tarefa/job, DAG, admissão e cancelamento | `src/mission-manager.js`, `mission-dag.js`, `mission-admission.js`, `mission-cancellation.js`, `src/orchestration.js`; `test/mission-*`, `test/audit-410-missions.test.js` | NOT_VERIFIED |
| Runtime de agentes via ACP, sessão/processo, executor de missões | `src/agent-runtime-contract.js`, `acp-session.js`, `acp-process.js`, `acp-mission-executor.js`; `test/acp-*`, `test/*acp*` | NOT_VERIFIED |
| Descoberta/adaptadores CLI, delegação e egress | `src/cli-providers.js`, `cli-missions.js`, `cli-egress-proxy.js`, `delegate.js`; testes CLI/dispatch | NOT_VERIFIED |
| Workspace, sandbox, processos e contenção nativa | `src/workspace.js`, `sandbox.js`, `sandbox-process.js`, `native-workspace.js`, `windows-job-process.js`; testes sandbox/process | NOT_VERIFIED |
| MCP/JSON-RPC, ferramentas, servidor stdio/HTTP | `src/mcp.js`, `tools.js`, `rpc.js`, `server.js`, `http.js`; testes de contrato/segurança | NOT_VERIFIED |
| Persistência/memória, SQLite, migrações, snapshot, backup, reparo, exclusão | `src/memory*.js`, `src/sqlite-memory*.js`, `src/memory-store*.js`; testes correspondentes | NOT_VERIFIED |
| Roteamento, provedores, orçamento, ledger e tentativas | `src/providers.js`, `provider-adapter.js`, `routing.js`, `budget*.js`, `usage*.js`, `provider-attempt-ledger.js`; testes de provider/budget/usage | NOT_VERIFIED |
| Auditoria, privacidade, redaction e recuperação | `src/audit-log.js`, `privacy.js`, `redact.js`, `mission-recovery.js`, `mission-task-reconciliation.js`; testes correspondentes | NOT_VERIFIED |
| Retenção, backup/restore, export/import e operação | `src/memory-backup*.js`, `memory-erase*.js`, scripts, docs e testes do projeto | NOT_VERIFIED |

## Funções AI Bridge (origem; preservar integralmente)

| Domínio | Trilhas de código/testes observadas | Equivalência em Parallax |
|---|---|---|
| OAuth: PKCE, callback local, cancelamento, refresh e status | `ai_bridge/oauth.py`, `oauth_login.py`; `tests/test_oauth.py`, `test_bridge_oauth.py` | NOT_VERIFIED |
| Fontes OAuth: Codex, Claude, Gemini CLI, Google Cloud ADC, Hugging Face, Cloudflare Wrangler e GitHub Copilot | `ai_bridge/oauth.py`; testes OAuth/provider | NOT_VERIFIED; confirmar cada fluxo e restrições atuais do fornecedor |
| Configuração de provedores, chaves, keyring, env, cookies e modelos | `ai_bridge/config.py`; `tests/test_bridge.py`, `test_desktop_settings.py` | NOT_VERIFIED |
| Proxy Anthropic Messages, OpenAI Responses e Chat Completions | `ai_bridge/proxy.py`, `responses_api.py`, `translate.py`; `tests/test_proxy*.py`, `test_translate.py`, `test_codex_responses.py` | NOT_VERIFIED |
| Streaming/pass-through, tool calls e adaptação de protocolo | `proxy.py`, `translate.py`, `responses_api.py`; `tests/test_compat.py`, `test_translate.py` | NOT_VERIFIED |
| Seleção/fallback/ordem de provedores, modelos e descoberta | `routing.py`, `discovery.py`, `compat.py`; `tests/test_routing*.py`, `test_multi_provider_catalog.py`, `test_discovery.py` | NOT_VERIFIED |
| Saúde, métricas, event log e histórico local | `proxy.py`, `eventlog.py`; `tests/test_metrics.py`, `test_eventlog.py` | NOT_VERIFIED |
| Integração com Claude Code, Claude Desktop e Codex Desktop, com estado reversível | `claude_code.py`, `claude_desktop.py`, `claude_desktop_gateway.py`, `codex.py`; `tests/test_claude_code.py`, `test_claude_desktop_detection.py` | NOT_VERIFIED |
| Descoberta/lançamento de clientes, tray, autostart e desktop UI | `launchers.py`, `bridge.py`, `ui/*`, `entry.py`; `tests/test_launchers.py`, `test_bridge.py`, `test_desktop_settings.py` | NOT_VERIFIED |
| Importação DeepSeek Harness, compatibilidade e logs | `dsh_import.py`, `compat.py`; `tests/test_dsh_import.py`, `test_compat.py` | NOT_VERIFIED |

## Evidência inicial de execução local

- Parallax no snapshot `531cbf...`: `npm run typecheck`, `npm run lint`, `npm test -- --run --maxWorkers=1 --reporter=dot` (**259 passed, 1 skipped**) e `npm run build`: PASS. Isso valida somente o Parallax isolado neste SHA.
- DZ23 no clone limpo `feat/qwen-review` SHA `3be188...`: `npm test`: 303/303 PASS, mas não prova o snapshot `2a2c...` da worktree G03 nem integração Parallax.
- AI Bridge no SHA `e5a76e...`: `pytest -q --basetemp <temp isolado>`: 227 passed. Sem credenciais e sem chamadas a provedor; isso valida os testes locais, não login real ou integração no Parallax.
- O primeiro pytest AI Bridge terminou erro apenas no cleanup de `pytest-current` por `PermissionError`; a repetição isolada com `--basetemp` passou 227 testes.

## Regras para promoção de cada item

Cada linha deve receber fonte/commit, função executável, consumidor de UI/IPC/API, autorização/credencial, evidência de teste de origem, teste integrado Parallax, comportamento de falha/cancelamento, estratégia de dados/migração e rollback. Até isso ser demonstrado: `NOT_VERIFIED`. Nenhuma referência visual, README, fixture ou diretório copiado conta como integração funcional.

## Verificação das cópias em Parallax (2026-12-17)

- Registro histórico de 2026-12-17: comparação anterior declarou DZ23 1.662/1.662 e AI Bridge 84/84. O total DZ23 não é reproduzível com uma exclusão explícita de artefatos compilados; ele foi supersedido pela verificação controlada de 2026-12-19 abaixo. A comparação AI Bridge 84/84 permanece evidência histórica, não foi refeita nesta auditoria.
- AI Bridge copiado: `pytest -q --basetemp <diretório isolado>` → 227 passed, exit 0.
- DZ23 copiado, execução sanitizada sem variáveis de credencial de provedores: `npm test` → 886 passed, 17 skipped, 2 failed, 905 total, exit 1; duração reportada pelo runner: 316.574 s. Evidência bruta: `artifacts/dz23-sanitized-test-rerun.log` fora do checkout.
- Causa observada: o teste espera `provider_timeout` e término comprovado de uma CLI Windows. `spawnCli` em `src/cli-providers.js` inicia via `child_process.spawn`; `killProcessTree` retorna falso no Windows quando o filho não fornece `terminateJobAndWait`, e `callCli` corretamente reporta `CLI process-tree cleanup could not be confirmed`. Na cópia não há `native/prebuilds` e o host não apresenta `cargo`, `rustc`, `cl.exe` nem `link.exe` disponíveis; prova nativa integrada não pode ser executada localmente. Não rebaixar a política de fail-closed nem contar este gate como PASS.
- Segunda falha sanitizada: `test/dashboard-sandbox-420.test.js:698` esperava o erro de timeout de staging, mas recebeu `sandbox_setup_failed` porque `docker_cleanup_rm_exit_nonzero` e `timed_out: true`; a validação levou 135.144 s. Não atribuir a causa raiz sem nova reprodução e inspeção do estado do Docker; gate permanece FAIL/causa NOT_VERIFIED.
- Próximo requisito para runtime real: compilar/empacotar o supervisor Windows Job Object e ligar `spawnCli` ao launcher confiável (ou fornecer evidência de prebuild do destino Parallax); então repetir teste de timeout, descida da árvore, MCP/ACP e build instalável. Paridade do destino continua `NOT_VERIFIED`.

## Verificações locais adicionais no checkout de integração (2026-12-19)

Checkout `work/parallax-unification`, branch `codex/v41-parallax-integration`, HEAD de base `531cbf335d30c52bcfa5a916e218dae119d68a97`; alterações de trabalho não commitadas. A matriz canônica contém 131 linhas de requisitos e todas estão `NOT_VERIFIED`; progresso funcional permanece **0/131 (0%)** até reconciliar IDs atômicos em G00. Estes resultados de suíte não promovem requisitos por contagem.

- AI Bridge copiado e adaptado: `python -m pytest -q -p no:cacheprovider --basetemp C:\Users\lmpra\Documents\Codex\2026-12-09\pre\artifacts\provider-bridge-oauth-final` → 238 passed, exit 0. O teste estático de bind foi atualizado para `make_server('127.0.0.1', ...)`; há teste HTTP local real para perfis API e OAuth, com provedor falso, em `tests/test_parallax_service.py`.
- Host Node do AI Bridge, incluindo integração via Python do sistema e executável PyInstaller Windows reconstruído: `src/main/provider-bridge-host.integration.test.ts` está incluído na suíte completa Parallax, abaixo.
- Parallax: `npm run typecheck` PASS, `npm run lint` PASS, `npm test -- --reporter=dot` → 276 passed, 1 skipped, exit 0; `npm run build` PASS, exit 0; `git diff --check` PASS. Build é local; instalador Electron, runtime instalado e comportamento OAuth com provedores reais continuam não verificados.
- `npm run build:provider-bridge` produziu `integrations/provider-bridge/dist/ParallaxProviderBridge.exe`. PyInstaller reportou imports ocultos ausentes `pycparser.lextab` e `pycparser.yacctab`; efeito no executável não foi isoladamente determinado. Integração via executável passou nos 2 testes acima.
- Fatia OAuth local: catálogo permite criar perfis para Codex, Claude e Gemini; a UI inicia login PKCE no navegador e permite cancelamento pelo processo principal; o serviço valida callback em localhost e não retorna tokens em estado/IPC; os modelos dos perfis entram no catálogo entregue ao Parallax. `tests/test_parallax_service.py` cobre criação/estado/cancelamento, callback não loopback e roteamento OAuth para um upstream falso; `src/main/provider-oauth-url.test.ts` cobre URLs permitidas e casos hostis. Os testes não fazem login nem troca de token real. Refresh OAuth em uso, descoberta atual dos modelos, outros perfis OAuth/CLI, integração dos destinos Claude/Codex e homologação instalada continuam `NOT_VERIFIED`.
- Sem commit, push, CI remoto, gasto de provedor, login real ou publicação nesta etapa.

## Reteste após revisão adversarial OAuth (2026-12-19)

- Revisão independente anterior identificou riscos no vínculo `state` do callback de erro, vazamento de corpo de erro OAuth, corrida entre cancelamento/remoção de perfil e persistência de token, limpeza de sessão expirada e callback HTTPS em localhost. As correções foram aplicadas no fluxo OAuth local; esta nova execução é reteste do código, não uma aprovação independente pós-correção.
- Backend AI Bridge atualizado: `python -m pytest -q -p no:cacheprovider --basetemp C:\Users\lmpra\Documents\Codex\2026-12-09\pre\artifacts\provider-bridge-oauth-hardening-full` → 246 passed, exit 0.
- Parallax: `npx vitest run src/main/provider-oauth-url.test.ts src/main/provider-bridge-host.integration.test.ts src/main/provider-bridge-host.test.ts --reporter=dot` → 12 passed, 3 arquivos, exit 0; `npm test -- --run` → 277 passed, 1 skipped, 30 arquivos, exit 0; `npm run typecheck` exit 0; `npm run lint` exit 0; `git diff --check` exit 0.
- Os testes adicionais cobrem estado forjado em erro de callback, callback de erro válido sanitizado, expiração/remoção/cancelamento durante troca de token e supressão de persistência de credencial após cancelamento. Não houve login real, chamada a provedor ou verificação pós-correção por revisor independente. OAuth real, refresh, instalação empacotada e comportamento dos fornecedores continuam `NOT_VERIFIED`.
- A matriz canônica permanece 131/131 `NOT_VERIFIED`; portanto, o progresso oficial ainda é **0/131 (0%)**. Estes resultados validam suites de código, mas não promovem por si só requisitos atômicos da matriz.

### Fechamento do achado concorrente e pacote Windows atualizado

- A revisão independente encontrou uma corrida entre a checagem final do cancelamento/perfil e `source.save(token)`. A checagem, persistência e invalidação do cache agora usam a mesma seção crítica `_LOCK`; foi adicionado `test_oauth_cancel_is_serialized_with_credential_commit`, que bloqueia `save()` e confirma que cancelamento concorrente aguarda o commit. Revisor independente reavaliou a alteração e confirmou que essa janela específica está fechada pela ordenação do lock. A semântica é explícita: se o cancelamento adquire o lock antes da validação final, não há persistência; se o commit entra primeiro, o cancelamento aguarda a conclusão.
- Regressão completa do AI Bridge após a correção: `python -m pytest -q -p no:cacheprovider --basetemp C:\Users\lmpra\Documents\Codex\2026-12-09\pre\artifacts\provider-bridge-oauth-final-race-full` → 247 passed, exit 0. Teste focado `tests/test_parallax_service.py` → 20 passed, exit 0.
- `npm run dist:win` foi reexecutado após a correção e terminou com exit 0. Smoke test do executável empacotado `release/win-unpacked/resources/ai-bridge/ParallaxProviderBridge.exe` com `{"id":2,"method":"ping","args":[]}` → resposta `ok: true`, exit 0. Instalador gerado: `release/Parallax-Setup-0.4.6.exe`, 141.538.995 bytes, SHA-256 `82AED29389F7ABCA80BEDC001848629ED3EA9E3E61F9086316543A048470AACB`.
- O instalador foi gerado e seu hash calculado, mas não foi instalado nem executado; login OAuth real, validação visual/funcional pós-instalação, integração real com provedores e CI remoto seguem `NOT_VERIFIED`. O build PyInstaller ainda registra imports ocultos ausentes `pycparser.lextab` e `pycparser.yacctab`, sem impacto isoladamente determinado.
- Nenhum commit, push, publicação, deploy ou chamada paga foi feito. Progresso da matriz V4.1 segue **0/131 (0%)**, pois G00 e a vinculação atômica da evidência continuam pendentes.

## G00 — congelamento e reconciliação inicial V4.1 (2026-12-19)

- Manifesto local fora do checkout: `outputs/baseline_manifest.json`, SHA-256 atual `3F901901965FCACF9A561C33B11C46EA69A3E22EDA2A095D29CE50AC6D131D0C`. O arquivo está marcado `IN_PROGRESS_NOT_FROZEN`: registra hashes dos seis documentos canônicos, SHAs observados, estado de worktrees, digests de árvores e diffs staged/unstaged; não representa aceite de G00. Raw patches e secrets `.env` não foram gravados; caches, `target`, builds e `node_modules` foram excluídos.
- SHA-256 dos documentos canônicos: Plano `166D124255DE0E9BA58D414AE1F7BAA68B154CD40B7ABDD225E993517DB07149`; GOAL `DD6B42EF99E7FF666C845E51038D0D2874B827D1595941950653D11DCC7299F7`; matriz `65EBA042165B83273C61EF5103A7156EADF140ACA2A3108136BB367ECDA40A25`; pareceres `FE1B8EEC2376926B9250F0AE3391F22F1B3B32A58665A3ED96EFDC26A92E5B17`; changelog `07DEC5C34684862D03FA8716FD21ABBE08FEB844BAECE0F639D6E3A12BF2A20E`; validação `B80B35527B8535E0BC14055FD760DC7EC346D0444BFE09624DE602D9B8865DCA`.
- Referências remotas observadas com `git ls-remote`: Parallax `main` `531cbf335d30c52bcfa5a916e218dae119d68a97`; AI Bridge `main` `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`; DZ23 `main` `57233db61b4317b9678e217c326d8f7db9fbdb5f`, `codex/goal-v3.1-g03` `2a2c8085b7e41a52154f54d48647158780845191` e `feat/qwen-review` `3be188bef6eb6818d204a9890d598034b940709f`. O Parallax local está em `codex/v41-parallax-integration` SHA `5d407aa42c9b8b5ded03d40abb97975b3454bd37`, ainda não enviado.
- O runtime DZ23 possui sete worktrees relevantes observadas. A worktree G03 em `2a2c808...` tem 39 caminhos modificados/staged; a branch de correlação de tentativas `861986e...` tem 6 modificações; reconciliação G00/native `057de01...` tem 1 não rastreada; contenção Windows `503f3da...` está limpa; baseline main `57233db...` tem `package-lock.json` não rastreado; recuperação DAG `bbc2983...` está limpa; empacotamento nativo `057de01...` tem 6 alterações. Todas foram preservadas. As branches têm bases diferentes; não fazer merge nem transplantar por nome.
- Recomparação read-only do snapshot G03 corrente com `integrations/agents-runtime`, excluindo `.git`, `node_modules`, caches, `dist`, `build`, `target` e `.env`: 381 arquivos de origem e 381 de destino; zero ausentes e zero extras; duas diferenças, exatamente `src/constants.js` e `src/native-workspace.js`, adaptações previamente identificadas para empacotamento. Hash do manifesto ordenado da árvore de origem `1211e935d77666cdbff195222c2b581cebff54610ebecef11dff9b4082bc349d`; destino `b5b8026b77cefc16f61e992401c08a37207c8339a9fd9719c3ac00bef08f081f`.
- Revisão read-only independente do crosswalk `G00_ATOMS_G00_G02_U01_U06_DRAFT.md` concluiu que ele é V3.1, usa IDs candidatos `V31:P:*` e não mapeia linha a linha para os 131 IDs V4.1. Decisão: `CORRIGIR`; mantê-lo apenas como análise histórica, sem usar seus candidatos para cobertura ou progresso. Ainda falta um ledger canônico V4.1 ID→cláusulas→aceite/teste/evidência.
- Checagem do gateway local AI Bridge: `bridge_health` PASS, mas `execution_enabled=false`; descoberta reportou 30 entradas, 17 `discovered`, 12 indisponíveis e zero executáveis. Qwen CLI `0.29.1` está descoberto e seu `--help` foi lido sem executar inferência; `--yolo` consta como proibido e a execução do gateway permanece desligada. DeepSeek não apareceu no catálogo. Não foram enviados jobs nem feitas chamadas pagas; revisões independentes DeepSeek/Qwen do Plano/GOAL V4.1 continuam `PENDENTES`.
- A matriz delimitada por `;` tem 131 linhas, 131 IDs únicos e 36 colunas; todas as 131 linhas estão `NOT_VERIFIED`. A validação V4.1 declara que preserva os 127 IDs e acrescenta `DEST-01…DEST-04`, mas o CSV/ZIP V4.0 citado como fonte não foi encontrado no workspace atual para comparação independente de conjuntos. A preservação dos 127 continua documentalmente declarada, porém `NOT_VERIFIED` até recuperar e comparar a fonte. Percentual oficial segue **0/131 (0%)**.
- AI Bridge não tem checkout Git separado disponível no diretório de trabalho atual; o HEAD remoto `main` permanece `e5a76e0...`. A árvore não contém arquivo `LICENSE`, mas o README público do repositório declara MIT. Preservar a declaração e confirmar/incluir o aviso de licença e titular de copyright adequados antes de distribuição. Login OAuth real, integração real de provedores e homologação em ambiente instalado permanecem `NOT_VERIFIED`.
- Revisão independente do G00, fontes locais limpas, versões e lockfiles, testes reproduzidos nas revisões atuais de cada origem, vínculo atômico V4.1 completo, auditor externo e conferência final do manifesto ainda pendentes; portanto G00 não está fechado.

## Auditoria independente dos destinos e do produto (2026-12-19)

Revisor independente read-only avaliou `DEST-01…DEST-04` e `PX-01…PX-06` no Parallax SHA `5d407aa42c9b8b5ded03d40abb97975b3454bd37`. Não alterou arquivos ou matriz e não fez login nem chamadas a provedores. Classificação permanece parcial/NOT_VERIFIED para todos os oito IDs.

- `DEST-01` Claude Code: há OAuth local no AI Bridge; faltam teste em cliente/conta reais, protocolo suportado, streaming, erros, cancelamento e remoção reversível.
- `DEST-02` Claude Desktop: existem `claude_desktop.py` e `claude_desktop_gateway.py`; falta validar configuração e conexão real, escopo de segredo, ferramentas, remoção e recuperação.
- `DEST-03` Codex Desktop: existe `codex.py` e catálogo OAuth; faltam prova em cliente real, versão/capacidades, inferência separada de execução e rollback.
- `DEST-04` CLIs agentes: existe catálogo/runtime MCP e testes de componentes; faltam execução integrada instalada, escopo autorizado de workspace, cancelamento, auditoria de missão, artefatos e revisão independente funcional.
- `PX-01` produto único: os componentes estão na árvore Parallax; faltam fluxos e distribuição sem janela Electron, credenciais de agente e reconciliação integral de contratos.
- `PX-02` painel único: telas existem; falta percurso acessível real entre Conversa/Debate/Missão, preservação de contexto e prova de que consentimento/permissão não atravessam projetos.
- `PX-03` continuidade entre interfaces: existe aplicação, runtime e servidor MCP; falta provar a mesma missão em app/CLI/MCP com cursor/replay, reconexão e idempotência.
- `PX-04` migração reversível: hashes e cópia de árvore não demonstram restauração de dados/configuração. Faltam duas execuções, migração, arquivos alterados, diff e rollback ensaiado.
- `PX-05` pacote: instalador gerado e smoke do sidecar passaram; falta instalação limpa e teste do runtime, addon nativo, serviço e plugin instalados.
- `PX-06` corte sem perda: o snapshot foi comparado, mas não há prova de propriedade/roteamento por cliente, locks, restauração ou paridade final de todas as funções.

Esta leitura reforça as lacunas para priorização; não substitui execução de testes nem aprova requisitos. A linha de evidência completa está em `outputs/baseline_manifest.json` com estado `IN_PROGRESS_NOT_FROZEN`.

## Comparação seletiva da branch de recuperação DZ23 (2026-12-19)

- Branch revisada: `codex/retry-recovery-manager`, HEAD `bbc29831915a99bf876173eceefadc5d684f3e65`; worktree limpa em `C:\Users\lmpra\.codex\worktrees\goal-dz23-recovery\dz23-subagents-universal-mcp`. Branch G03 de referência: `codex/goal-v3.1-g03`, SHA `2a2c8085b7e41a52154f54d48647158780845191`, com alterações locais preservadas.
- Comparação SHA-256 de `src/mission-recovery.js`, `src/mission-manager.js`, `src/mission-dag.js`, `src/core.js`, `src/provider-attempt-ledger.js` e `test/audit-410-missions.test.js`: os seis arquivos G03 correspondem byte a byte aos seis arquivos já importados em `integrations/agents-runtime`; os seis diferem da branch `bbc2983`. Evidência: `Get-FileHash -Algorithm SHA256` nos dois checkouts e destino.
- A branch `bbc2983` implementa retomada de retries de DAG após reinício. G03 contém uma revisão posterior dos mesmos módulos. Não copiar/cherry-pickar a branch inteira: há risco de regressão e nenhum ganho comprovado nesta comparação. A branch original foi preservada e nenhuma alteração de runtime foi necessária.
- `src/task-correlation.js` existe na branch de recuperação consultada, mas não em G03 nem no destino integrado. Não foi demonstrada diferença funcional que justifique portar isoladamente esse refactor; manter como candidato para comparação de contratos.
- A checagem compara conteúdo, não homologa comportamento. Testes de recuperação no Parallax não foram repetidos neste bloco. Matriz: nenhum requisito promovido; progresso permanece **0/131 (0%)**.

## Delta DZ23 atual e contenção de CLIs Windows (2026-12-19)

- A worktree DZ23 codex/goal-v3.1-g03 permanece em SHA 2a2c8085b7e41a52154f54d48647158780845191, com 39 caminhos modificados preservados. Uma cópia path→path foi feita para integrations/agents-runtime; comparação SHA-256 dos 39 arquivos depois da cópia mostrou que a árvore contém o delta local. As diferenças intencionais locais são src/cli-providers.js e test/cli-process.test.js, ampliadas para a correção abaixo. Worktree de origem não foi editada.
- Reexecução completa do runtime após a cópia, antes da correção Windows: npm test → 887 passed, 17 skipped, 1 failed de 905, exit 1. Falha: test/account-providers-430.test.js esperava provider_timeout, recebeu provider_error pois spawnCli usava child_process.spawn sem Windows Job Object e killProcessTree não confirmava encerramento da árvore. Isso demonstrou lacuna de contenção no launcher de conta, não autoriza relaxar o fail-closed.
- Correção local: extraído src/cli-process.js; no Windows, spawnCli exige addon Job Object carregável, usa createWindowsJobProcessSpawnerFromAddonPath, envia stdin como Buffer e nunca cai para spawn sem contenção. cliAccountStatus retorna policy_blocked com windows_process_containment_unavailable antes de iniciar a CLI se o addon não carregar. Linux/macOS seguem usando spawn e killProcessTree. O teste de timeout real é pulado quando não há addon validável; foram adicionados testes fail-closed para launch e status sem iniciar processo.
- Verificação local dos novos caminhos sem addon: node --test --test-name-pattern="Windows CLI launch fails closed" test/cli-process.test.js → 1 passed; node --test --test-name-pattern="Windows CLI status blocks" test/account-providers-430.test.js → 1 passed. npm run check no runtime → Syntax checked: 228 JS files, 0 lint problems. Não foi possível executar o teste real de timeout Windows após a correção porque não há addon local.
- Build do addon MSVC tentado offline com o lockfile: cargo build --locked --offline --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc → FAIL por link.exe not found. Tentativa GNU offline → FAIL porque napi não encontrou libnode.dll. Rust/Cargo e MinGW existem, mas compiladores/linkers de Visual Studio não foram encontrados. Nenhuma ferramenta/dependência foi instalada.
- package.json de Parallax agora oferece build:agents-runtime-native e check:agents-runtime-native; dist:win compila o alvo MSVC, empacota o .node, executa runtime-smoke.mjs e só depois monta o instalador. .github/workflows/release.yml configura Rust MSVC e roda build/smoke antes da suíte. Esses passos de CI não foram executados no remoto; o instalador anterior não contém addon confirmado e não foi substituído.
- Parallax local após as mudanças: npm run typecheck PASS, npm run lint PASS, npm test -- --reporter=dot → 277 passed, 1 skipped, exit 0; npm run build PASS; git diff --check PASS. O build é local e não comprova addon, instalador, login OAuth real, CLI real ou release.
- Nenhum ID da matriz foi promovido por esses resultados; matriz canônica continua 131 NOT_VERIFIED, progresso **0/131 (0%)**. Sem push/CI remoto, sem provider call, sem instalação.

## Correções de transporte de processo e callback OAuth (2026-12-19)

- Revisão adversarial do launcher Windows identificou perda de stdin/EOF quando `spawnCli` terminava stdin antes de o handle nativo assíncrono ser anexado. `WindowsJobChild` foi extraído para `src/windows-job-child.js` e agora enfileira writes e EOF até a anexação; erros, saída, cancelamento e falha de startup concluem os callbacks pendentes. Teste `node --test test/windows-job-process.test.js` → 33 passed, exit 0, incluindo payload e EOF antes do startup tardio.
- O revisor também encontrou que o gate do release executava apenas `runtime-smoke.mjs`; não verificava o ciclo real de contenção de processo. `scripts/check-agents-runtime-native.mjs` agora executa os smoke tests de runtime e de subprocesso Windows, e `check:agents-runtime-native` usa esse gate. A prova local com addon real não pôde ser feita: build MSVC requer `link.exe`, ausente nesta máquina; o alvo GNU falha porque `napi` não encontra `libnode.dll`. `process-smoke.mjs` portanto permanece `NOT_RUN` localmente. A execução Windows confiável depende do CI com MSVC; ainda sem push/CI remoto.
- Foi corrigido vazamento no endpoint `/oauth/callback` do proxy AI Bridge: parâmetros/erros do provedor e exceções já não aparecem em HTML/log; erro de callback tenta consumir apenas o `state` recebido via `cancel_from_callback`, liberando login pendente válido sem aceitar ou registrar o detalhe do provedor. A página local usa identidade Parallax. `python -m pytest -p no:cacheprovider --basetemp <temp> integrations/provider-bridge/tests -q` → 250 passed, exit 0; `npm run build:provider-bridge` → PASS, PyInstaller gerou novamente o executável. O teste existente `provider-bridge-host.integration.test.ts` com o executável empacotado → 2 passed, exit 0; sem login/troca OAuth real.
- Revisão independente textual do diff OAuth não encontrou finding confirmado para os vetores descritos; não acessou o checkout nem verificou ciclo completo/replay. Testes locais cobrem sanitização e a chamada de cancelamento por state; validação real de fornecedor e state/replay ponta a ponta permanecem `NOT_VERIFIED`.
- A UI de Configurações → Provedores agora chama a integração de `Gateway local Parallax` e descreve o uso por API/OAuth dentro das conversas do Parallax, sem apresentar AI Bridge como um produto separado. Typecheck/build e suíte renderer atual passaram; inspeção visual em Electron continua pendente.
- Revisão independente estática do novo `WindowsJobChild` encontrou que `writeStdin()` após EOF solicitado poderia depender do erro genérico do stream. Correção adicionada: `#stdinEndRequested` fecha explicitamente a API, e `closeStdin()` é idempotente; o teste verifica `windows_job_process_closed` após EOF. Regressão isolada atualizada: 33 passed, exit 0. A revisão de confirmação desta última correção está pendente.
- Parallax: `npm run typecheck`, `npm run lint`, `npm test -- --reporter=dot` → 277 passed, 1 skipped, exit 0; `npm run build` → PASS, exit 0. Runtime integrado: `npm run check` → 229 JavaScript files, 0 lint problems; teste isolado do `windows-job-process` → 33 passed. A suíte integral `npm test` do runtime terminou `FAIL` (exit 1) nesta máquina Windows sem addon nativo: testes que esperam execução de CLIs receberam `windows_process_containment_unavailable`/não produziram os resultados esperados. Nenhuma execução desprotegida foi introduzida para fazer a suíte passar.
- Inventário UI independente segue mostrando missões de execução ACP indisponíveis no host Electron: composição ainda não injeta `acpExecutor`, o grant é somente leitura e `mission_start` permanece cobrável/bloqueado sem um adaptador de inferência aprovado. Nenhum fluxo de execução foi falsamente habilitado neste bloco.
- Arquivos de evidência de build/teste permanecem no diretório já não rastreado `artifacts/`, não staged. Matriz canônica permanece **131/131 NOT_VERIFIED, 0/131 (0%)**: a evidência técnica da fatia não equivale à reconciliação requisito→teste necessária para G00.
