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

- Comparação fonte→destino por caminho e SHA-256: DZ23 1.662/1.662 arquivos idênticos; AI Bridge 84/84 idênticos; zero ausentes/extras/divergentes (excluídos somente `.git`, dependências/caches/builds e `.env` real).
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
