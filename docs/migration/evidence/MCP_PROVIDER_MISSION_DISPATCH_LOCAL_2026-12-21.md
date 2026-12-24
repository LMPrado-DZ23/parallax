# MCP provider mission dispatch — local evidence

## Scope

Added the `mission_start_provider` MCP tool for requesting an API/OAuth-backed mission. The request crosses the stdio MCP server and the authenticated loopback desktop bridge. The Electron main-process callback routes it through provider-mission validation and the existing native consent dialog before it opens the provider gateway. API/OAuth mission execution remains distinct from local ACP/CLI execution.

The public tool schema exposes bounded project, DAG node, target, rate, routing and budget fields and rejects unknown request keys before bridge dispatch. The main process remains authoritative and validates the full mission again.

The existing renderer IPC provider-start handler now calls the same main-process mission executor while retaining its trusted-window sender check. MCP requests use a deterministic mission ID derived from the request ID and validated mission content; concurrent identical requests share the in-flight start promise. An unresolved admission returns an error for reconciliation instead of dispatching another request.

## Verification

- `npx vitest run src/mcp/server.test.ts src/mcp/runtime-bridge.integration.test.ts --maxWorkers=1` — PASS, 2 files, 14 tests; exit 0.
- `npx vitest run src/mcp/server.test.ts --maxWorkers=1` — PASS, 1 file, 13 tests, including malformed-request rejection before bridge dispatch; exit 0.
- `npm run build` — PASS, including typecheck, Vite renderer build and Electron bundle; exit 0.
- `npm test -- --maxWorkers=3` — PASS, 67 files, 577 passed, 1 skipped; exit 0.
- `git diff --check` — PASS, exit 0; existing CRLF normalization warnings only.
- No API/OAuth provider call was made. MCP integration tests use a local fixture callback and do not exercise the Electron native dialog or live provider dispatch.

## Acceptance limits

- External MCP clients and the native Electron consent flow have not been exercised end-to-end in this block.
- The full H13 matrix criterion remains open; it covers all listed MCP operations and clients, authorization, errors, progress, cancellation, resume and transports.
- No independent reviewer was available: the agent service reported its thread limit.
- No matrix row was promoted. The V4.1 matrix remains 132 `NOT_VERIFIED` rows.

## Worktree

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`
- Local changes remain uncommitted. No push, publication, deployment or provider spend occurred.

## Revalidação MCP e revisão independente (2026-12-21)

- Um revisor independente inspecionou o despacho MCP API/OAuth. Achado: payloads diferentes com o mesmo request ID poderiam compartilhar o primeiro resultado. Reprodução/inspeção: `deriveDz23McpProviderMissionId` incorpora request ID e os campos validados da missão ao hash SHA-256; o teste de regressão existente confirma que objetivo diferente gera ID diferente. Disposição: a parte de payload divergente não foi reproduzida e está incorreta para os campos validados; a preocupação real de cancelamento entre chamadas idênticas foi confirmada e corrigida.
- Correção: deduplicação passou a usar `SharedAbortableFlights`, que preserva uma execução idempotente compartilhada, cancela apenas a inscrição do solicitante que desconectou e aborta a execução somente quando todos cancelam. Adicionados testes para compartilhamento, cancelamento isolado, cancelamento de todos e retry após falha.
- Correção: após o diálogo nativo e novamente antes de abrir o gateway, o processo principal verifica se há janela confiável viva e, em chamadas IPC, se o sender continua sendo o da janela atual.
- `npx vitest run src/main/shared-abortable-flight.test.ts src/main/dz23-mission-consent.test.ts src/main/dz23-mcp-runtime-bridge.test.ts --maxWorkers=1` — PASS, 3 arquivos, 29 testes; exit 0.
- `npm run typecheck` — PASS; exit 0.
- `npm test -- --maxWorkers=3` — PASS, 68 arquivos, 581 aprovados, 1 ignorado; exit 0.
- `npm run build` — PASS, typecheck + Vite + bundles Electron; exit 0.
- `git diff --check` — PASS, exit 0; avisos de normalização CRLF preexistentes/da árvore.
- Limites: a revalidação da janela é coberta por inspeção e não por diálogo Electron automatizado; cliente MCP externo, corrida de fechamento nativa e provedor real continuam NOT_VERIFIED. O descriptor do bridge usa bind em `127.0.0.1`, token aleatório de 256 bits e criação com modo solicitado `0600`; ACL efetiva no Windows e proteção contra processos locais com acesso ao perfil não foram verificadas.
- Baseline upstream Parallax: `npm test -- --maxWorkers=3` falhou antes de coletar testes porque `vitest` não é reconhecido; inspeção confirmou ausentes `node_modules/.bin/vitest.cmd` e `node_modules/vitest/vitest.mjs` na cópia limpa. Nenhuma instalação foi feita. Classificação: baseline NOT_RUN por dependências ausentes, não falha de produto.
- A matriz permanece com 132 linhas `NOT_VERIFIED`; nenhum ID promovido. G00 não foi fechado; percentual funcional e previsão de término seguem NOT_VERIFIED. Estado local não commitado; sem push, publicação, deploy ou chamadas pagas.

## Pós-correção do helper de cancelamento — resultado fechado (2026-12-21)

- Revisão independente de follow-up do helper: PASS para os cinco pontos auditados (cancelamento antes de iniciar, sinal pós-registro do listener, isolamento entre assinantes, bloqueio de retry durante operação cancelada não cooperativa, limpeza/retry após liquidar). O revisor reexecutou `npm exec vitest -- run src/main/shared-abortable-flight.test.ts --maxWorkers=1`: PASS 6/6, exit 0. Sem alterações ou chamadas externas pelo revisor.
- `npm test -- --maxWorkers=3` após a correção: PASS, 68 arquivos, 583 pass, 1 skip, 0 fail (584 total), exit 0.
- `npm run build`: PASS, typecheck + Vite + bundles Electron, exit 0.
- `npm run typecheck`: PASS; `git diff --check`: exit 0, avisos CRLF conhecidos.
- Limites mantidos: cliente MCP/Electron real, desconexão durante despacho, efeito externo que ignore abort e colisão de chave continuam NOT_VERIFIED. A matriz segue 132/132 `NOT_VERIFIED`, nenhum ID promovido.

## Retry idempotente do início após reinício do runtime (2026-12-21)

- `node --test --test-name-pattern="mission_start idempotency survives process restart" test/audit-410-missions.test.js` em `integrations/agents-runtime`: PASS, 2/2 (filesystem e SQLite WAL), exit 0.
- O teste usa caller local bloqueado/mockado, registra o primeiro job, reinicia o runtime num processo-filho usando o mesmo diretório de estado, reapresenta o mesmo idempotency key e comprova o mesmo `job_id`, `persisted=true`, sem uma segunda dispatch. Também reapresenta argumentos alterados e espera `idempotency_conflict`; o token cru não fica persistido.
- Em conjunto com a derivação de mission ID pelo request ID + conteúdo de missão e com a revalidação `Dz23MissionRuntimeSession`, a evidência cobre o replay local após restart do runtime se o cliente reutilizar o mesmo request. Não cobre a travessia real MCP/HTTP durante uma desconexão, nem o restart do processo Electron enquanto o gateway local ainda pode estar ativo.
