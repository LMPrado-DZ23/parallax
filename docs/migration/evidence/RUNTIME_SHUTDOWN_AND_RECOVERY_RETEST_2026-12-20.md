# Runtime shutdown and recovery retest — 2026-12-20

## Scope

Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`  
Branch: `codex/v41-parallax-integration`  
HEAD at inspection: `8d431417d46bc350cce8addaf9552b6593a90d49`  
Worktree: already broadly modified before this retest; no commit or push was made.

This block addresses runtime shutdown correctness, tests that closed their memory store before asynchronous mission settlement, and honest reporting when the Windows Job Object addon is unavailable.

## Changes

- `integrations/agents-runtime/src/http.js`: bound the wait for the HTTP server close callback. If callback delivery is not confirmed by the grace deadline, close active sockets and report `settled:false`, `accept_closed:false`; the runtime must not close storage as if the transport drain succeeded. Expose a narrow handler-settlement promise for controlled teardown verification.
- `integrations/agents-runtime/test/http-security.test.js`: add a case that suppresses the close callback and proves the shutdown promise remains bounded; assert the normal and unconfirmed result shapes.
- `integrations/agents-runtime/test/cli-process.test.js` and `account-providers-430.test.js`: subprocess integration fixtures skip with an explicit reason when Windows Job Object containment is unavailable. Status/policy-only and fail-closed tests remain active.
- `integrations/agents-runtime/test/audit-410-missions.test.js`: wait for recovered jobs to settle before a test closes its backing store.
- `integrations/agents-runtime/test/mission-dlq-redrive.test.js`: wait for both the original and redriven mission to settle; assert the durable redrive authorization before teardown; bound the final terminal wait at 60 seconds and attach persisted-state diagnostics on failure.
- `integrations/agents-runtime/test/mission-manager-acp-executor.test.js`: allow 10 seconds for controlled shutdown races to persist cancellation on slower filesystems; separate tests still prove unconfirmed work is reported and timeout is bounded.

## Evidence

- `node --test --test-name-pattern="graceful shutdown finishes|shutdown reports handlers|shutdown stays bounded" integrations/agents-runtime/test/http-security.test.js` — PASS, 3/3, exit 0. The forced-socket-close test now waits for handler settlement before temporary-directory teardown.
- `node --test integrations/agents-runtime/test/cli-process.test.js` — PASS, 1 passed and 3 skipped because the Windows Job Object addon is unavailable, exit 0. The active test confirms CLI launch fails closed without the addon.
- `node --test --test-name-pattern="claimed retry after crashed owner" integrations/agents-runtime/test/audit-410-missions.test.js` — PASS, 1/1, exit 0.
- `node --test --test-name-pattern="mission deadline aborts" integrations/agents-runtime/test/audit-410-missions.test.js` — PASS, 1/1, exit 0.
- `node --test --test-name-pattern="restart retry recovery accepts default resume_plan false" integrations/agents-runtime/test/audit-410-missions.test.js` — PASS, 3/3 including filesystem and SQLite, exit 0.
- `node --test --test-name-pattern="dead-letter redrive is admitted through MCP" integrations/agents-runtime/test/mission-dlq-redrive.test.js` — PASS, 2/2 including filesystem and SQLite, exit 0; repeated after full-suite runs and passed again, including the 60-second bounded terminal wait.
- `node --test --test-name-pattern="a paused job cancel racing lease release" test/audit-410-missions.test.js` — PASS, 1/1 in isolated rerun, exit 0.
- `node --test --test-name-pattern="Docker Git producer reads a separate-git-dir repository" test/dashboard-sandbox-420.test.js` — PASS, 1/1 in isolated rerun, exit 0.
- `npm run check:agents-runtime-bundle` — PASS; runtime bundle built and smoke test reported 39 MCP tools, mission tool discoverable, no mission dispatched, exit 0.
- `npm run build` — PASS; typecheck, Vite renderer build and Electron main/preload build completed, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `git diff --check` — PASS; line-ending warnings only, exit 0.
- Independent adversarial review of HTTP shutdown: confirmed the close-callback hang and verified its fix; did not find a remaining `pending_count` false-success race under Node `server.close()` semantics. A handler-registration-at-close-boundary reproducer remains NOT_VERIFIED.
- Independent test review: verified that the CLI skips are conditional on Windows and async jobs are awaited before teardown. Flagged loss of queue-payload assertions in the first test revision; the test now captures and asserts the admitted redrive spec at the durable mutation boundary. The reviewer did not execute this latest revision.
- Independent focused execution of the pause/resume cases: PASS, 3/3, about 38.4 seconds total. This did not reproduce the >150-second durations seen under the full suite; the source of that contention remains NOT_VERIFIED.
- Native Windows addon build attempt: FAIL before compilation because `link.exe` (MSVC linker) is missing. No tool or dependency was installed. Consequently native process-tree runtime tests remain NOT_VERIFIED on this machine.
- Full Node runtime suite rerun: FAIL, 972 passed, 2 failed, 29 skipped of 1003 (`node --test --test-concurrency=4`, exit 1; log `%TEMP%\parallax-agents-runtime-node-final2-20261220.log`). The HTTP handler teardown failure from the prior run is fixed. The two remaining failures were (a) paused-job cancel/lease-release race condition timeout after 203 s and (b) separate-git-dir Docker sandbox cleanup returned nonzero. Both exact tests passed in isolated reruns: lease race 1/1 in 6.8 s; Docker fixture 1/1 in 23.1 s. This supports test-run contention as the cause but does not turn the full-suite result into PASS; full suite remains FAIL until a clean integrated rerun completes.
- UI: a fresh Electron instance from this checkout displayed `file:///C:/Users/lmpra/Documents/Codex/2026-12-09/pre/work/parallax-unification/dist/renderer/index.html`. The gateway panel and disabled/no-profile states rendered; no provider call or CLI activation was triggered. This is a local UI observation, not end-to-end provider proof.

- Dependency provenance: `Get-Item node_modules` reports a Junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`; runtime versions were Node `v26.13.1` and npm `11.20.0`. The tests and build used that shared dependency tree, not a fresh `npm ci` from this checkout lockfile. Package-lock equivalence is therefore NOT_VERIFIED. No install was performed; isolated dependency installation awaits the authorization required by the supplied AGENTS.md.
## Limits and matrix status

The shutdown, recovery and UI evidence does not establish atomic V4.1 requirement completion. The canonical matrix remains at **0/131 verified** pending G00 reconciliation and requirement-to-evidence linking. No release-ready or overall-completion claim is made.

## Follow-up review disposition (2026-12-20)

Uma revisão estática de subagente local posterior listou achados adicionais. Os achados abaixo foram confrontados com o código e reproduções no checkout atual; o parecer estático não é tratado como prova de falha.

| Achado reportado | Disposição atual | Evidência / limite |
|---|---|---|
| HTTP poderia encerrar sem aguardar handlers | Parcialmente refutado para falso sucesso; continua fail-closed quando handlers não assentam | `node --test test/http-security.test.js test/mission-manager-acp-executor.test.js` PASS, 29/29. Os casos `HTTP shutdown reports handlers still active after forced socket close` e `graceful shutdown finishes in-flight work...` foram executados. O timeout de handler retorna não assentado; `server.js` não fecha memória nesse resultado. Saída real do processo com handler que não termina continua NOT_VERIFIED. |
| `missionQueueWorker.stop()` aguarda sem limite | Refutado no código e caso executado | O worker usa `Promise.race` com `graceMs`; teste `queue worker stop is bounded while a recovery scan is blocked` PASS. |
| Falha ao persistir estado terminal seria engolida | Refutado no código e caso executado | `job.persistenceError` propaga para `missionShutdown`; teste `runtime shutdown reports terminal-state persistence failure as unconfirmed` PASS. |
| Corrida de admissão poderia lançar missão após shutdown | Refutado para o caso com barreira de admissão testado | `missionShutdown({closeAdmission:true})` espera `launchReady`; teste `shutdown closes mission admission and settles a mission already inside admission` PASS. Não cobre toda combinação de transporte/armazenamento. |
| Timeout stdio com `unref()` poderia não limitar encerramento | NOT_VERIFIED em processo real | Há timeout referenciado do transporte e hard-stop referenciado no servidor, mas não existe nesta verificação subprocesso com handler stdio que ignore abort. Não declarar ciclo de vida do processo provado. |
| Persistência pode ficar incompleta quando encerramento falha | NOT_VERIFIED para processo interrompido após resultado não assentado | O servidor retorna código não zero e não fecha a memória como sucesso; falta subprocesso com escrita bloqueada/retomada para demonstrar a durabilidade terminal após saída. |

Comando de reteste: `node --test test/http-security.test.js test/mission-manager-acp-executor.test.js` em `integrations/agents-runtime` → 29 aprovados, 0 falhas, 0 ignorados, exit 0. Uma tentativa anterior usou caminhos relativos da pasta errada e terminou antes de executar testes (`Could not find ...`); foi corrigida para os caminhos acima. Nenhum arquivo de código foi alterado para este reteste.
