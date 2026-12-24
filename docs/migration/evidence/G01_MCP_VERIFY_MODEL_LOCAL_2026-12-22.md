# G01 — MCP verify_model local slice

Date: 2026-12-22
Repository: Parallax worktree `work/parallax-unification`
Branch: `codex/v41-parallax-integration`
HEAD before local edits: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
State: local dirty worktree; no commit or push was created.

## Implemented

- Added the public MCP `verify_model` tool for one explicit `provider:model`, explicit key/OAuth credential source, positive declared rates, bounded timeout and output cap, and mandatory `confirm_billable=true`.
- Routed the tool over the authenticated loopback desktop bridge. The desktop main process validates the request, shows native owner consent before acquiring credentials or opening the provider gateway, and then starts a one-call gateway pinned to the selected provider, model, origin, path and credential source.
- Routed the single verification through the existing DZ23 runtime `verify_model` budget path with a local daily system cap of US$0.10 based on user-declared rates. Consent describes that this is not a provider invoice cap.
- Added API-key and OAuth gateway selection; the OAuth path requires an existing ready and connected account. The tool does not discover or switch credentials.
- Passed the selected maximum output-token value into the consent estimate.
- Provider generation is never automatic, retried or failed over. The local test suite used fixtures and made no provider inference calls.

## Verification

EVIDENCE: `npm run typecheck` | PASS, exit code 0 | TypeScript project, Node and MCP configurations.

EVIDENCE: `npx vitest run src/main/dz23-mcp-model-verification.test.ts src/main/dz23-provider-gateway.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts` | PASS, 6 test files / 80 tests, exit code 0 | Fixtures cover validation, consent refusal/acceptance, output cap disclosure, pinned API key/OAuth routes, bridge result filtering, MCP schema/tool registration and existing runtime bridge behavior.

EVIDENCE: `npx oxlint src/main/dz23-mcp-model-verification.ts src/main/dz23-mcp-model-verification.test.ts src/main/dz23-provider-verification-consent.ts src/main/dz23-provider-gateway.ts src/main/dz23-provider-gateway.test.ts src/main/dz23-mcp-runtime-bridge.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/dz23-mcp.ts src/main/index.ts src/mcp/server.ts src/mcp/server.test.ts src/mcp/runtime-bridge.ts` | PASS, exit code 0.

EVIDENCE: `npm run build` | PASS, exit code 0 | Typecheck, Vite production renderer build and Electron main/preload bundle build completed. Generated renderer bundle was 1,351.39 kB (393.34 kB gzip); bundle-size optimization remains outside this slice.

EVIDENCE: `git diff --check` | PASS, exit code 0 | Git reported line-ending normalization warnings for existing dirty files; no whitespace errors. No cleanup or normalization was applied.

## Limits and pending checks

- NOT_VERIFIED: actual API-key or OAuth inference; no real provider call was made under the no-spending instruction.
- NOT_VERIFIED: packaged Electron production composition and provider-specific OAuth origin compatibility.
- NOT_VERIFIED: DZ23 source parity for provider-only target selection; this public Parallax tool requires an exact `provider:model` pair.
- Independent review: a read-only reviewer completed with verdict `PARTIAL / NOT_VERIFIED`; it did not execute tests or real inference. It identified cancellation propagation and timeout mismatches. The local implementation now propagates the caller signal through MCP `callTool` and passes the full selected timeout through the runtime and provider gateway (maximum 60 seconds). Native consent still precedes gateway creation.
- Reviewer observation: caller-declared rates do not enforce the provider invoice. The consent text already states that the DZ23 daily calculation is not an invoice cap; no stronger financial guarantee is claimed.
- EVIDENCE: `npm run typecheck` after review corrections | PASS, exit code 0.
- EVIDENCE: `npm run build` after the current MCP cancellation/timeout source edits | PASS, exit code 0 | Typecheck, Vite production renderer and Electron main/preload bundles. Renderer bundle: 1,351.39 kB (393.34 kB gzip). This does not prove Windows packaging/installer, live UI consent, or real provider inference.
- NOT_VERIFIED: the reviewer raised provider-specific OAuth origin compatibility. The main process pins auth source, model and base URL, while the OAuth-specific origin policy still needs a separate focused verification.
- EVIDENCE: focused regression suite after review corrections: `npx vitest run src/main/dz23-mcp-model-verification.test.ts src/main/dz23-mcp.test.ts src/main/dz23-provider-gateway.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts` | PASS, 6 files / 81 tests, exit code 0. Includes signal handoff and abort-before-execute coverage.
- EVIDENCE: targeted `npx oxlint src/main/dz23-mcp-model-verification.ts src/main/dz23-mcp-model-verification.test.ts src/main/dz23-provider-gateway.ts src/main/dz23-mcp.ts src/main/index.ts` | PASS, exit code 0.
- EVIDENCE: `git diff --check` | PASS, exit code 0; existing CRLF/LF normalization warnings only.
- EVIDENCE: first full `npm test` after the review change | FAIL, 71/72 files and 631/632 executed tests passed; one 20-second timeout in `dz23-mission-runtime-session.test.ts` for uncertain-start reconciliation. This file is outside the edited set.
- EVIDENCE: isolated reproduction `npx vitest run src/main/dz23-mission-runtime-session.test.ts -t "blocks duplicate starts and reports the mission for reconciliation when the start receipt is uncertain"` | PASS, 1 test / 27 skipped, exit code 0. The suite-wide timeout is not reproduced in isolation; a bounded-worker full-suite rerun is required before classifying it as contention.
- EVIDENCE: bounded full suite `npm test -- --maxWorkers=4 --no-file-parallelism` | FAIL, 71/72 files; 629 passed, 3 failed, 1 skipped. The uncertain-start test passed on this run. Three `src/main/cli-agents.test.ts` security opt-in cases timed out at 20 seconds. This command used Vitest's supported `--maxWorkers=4 --no-file-parallelism` options; an earlier attempted `--minWorkers` option was unsupported and ran no tests.
- EVIDENCE: isolated CLI security timeout reproduction `npx vitest run src/main/cli-agents.test.ts -t "CLI que lê o arquivo vira bloqueada|mesma versão com executável trocado|grava de novo por cima do arquivo existente"` | PASS, 3 tests / 80 skipped, exit code 0.
- EVIDENCE: bounded full suite `npm test -- --maxWorkers=4` | FAIL, 67/72 files; 626 passed, 6 failed, 1 skipped. It reported multiple unrelated 20-second test timeouts, two 60-second runtime verification timeouts, one MCP integration failure reporting the desktop runtime unavailable, and one temporary-directory cleanup error. Some timed-out tests pass alone only with an extended diagnostic timeout, so runtime latency is observed; root cause (runtime behavior, machine load, or parallel-runner interaction) remains NOT_VERIFIED.
- EVIDENCE: the formerly timed-out `agent-runtime-host` test `lists missions only for the selected project and keeps execution controls outside the workspace grant`, run by exact name with `--maxWorkers=1 --testTimeout=90000` | PASS, 1 test / 6 skipped, exit code 0; Vitest duration 11.68 s. This demonstrates isolated passability only; the full-suite failures remain unresolved.
- NOT_RUN: an initial attempt to isolate the mission-runtime cancellation case used a non-matching test-name filter and collected 0 tests (1 file skipped, 28 tests skipped, exit code 0). It is not evidence of a pass; the correctly filtered result is recorded below.
- EVIDENCE: exact-name mission-runtime cancellation test `keeps cancellation scoped to its owned terminal job and confirms runtime cleanup`, run with `--maxWorkers=1 --testTimeout=90000` | PASS, 1 test / 27 skipped, exit code 0; Vitest duration 44.31 s. That duration exceeded the 20 s timeout used by prior suite runs, but it does not establish why that run was slow.
- EVIDENCE: same exact-name test rerun with `--maxWorkers=1 --testTimeout=90000 --reporter=verbose` | PASS, 1 test / 27 skipped, exit code 0; the test itself took 8.480 s and the Vitest run 11.43 s. The earlier 44.31 s duration was not reproduced. Cause of the timing variance remains `NOT_VERIFIED`.
- EVIDENCE: exact-name cancellation test rerun with default Vitest timeout and `--maxWorkers=1 --reporter=verbose` | PASS, 1 test / 27 skipped, exit code 0; the test itself took 7.319 s and the Vitest run 13.20 s.
- EVIDENCE: focused six-file regression rerun with `--maxWorkers=2` | FAIL/INCOMPLETE, `src/mcp/runtime-bridge.integration.test.ts` reported its single integration test failed after 11.803 s. The runner remained alive after emitting the failure and was interrupted with Ctrl+C; final counts and the detailed assertion output were not collected. Do not count this run as a complete suite result.
- EVIDENCE: isolated `npx vitest run src/mcp/runtime-bridge.integration.test.ts --maxWorkers=1 --testTimeout=90000 --reporter=verbose` | PASS, 1 test, exit code 0; the integration test took 10.275 s (Vitest total 14.05 s). The failure under two workers was not reproduced in isolation, so no product defect is assigned from the incomplete group run.
- EVIDENCE: focused six-file rerun with `--maxWorkers=1 --no-file-parallelism` | INCOMPLETE/NOT_RUN to completion; no final test report appeared during the observation window, and the owned Vitest process was interrupted with Ctrl+C. This run has no pass/fail count and is not evidence for or against the slice.
- EVIDENCE: full `npm test -- --maxWorkers=4` after increasing only the `project_init` bridge timeout | FAIL, 71/72 files; 632 passed, 1 failed, 1 skipped. The `runtime-bridge.integration.test.ts` project_init case passed; the remaining failure was the runtime cancellation/cleanup test timing out at the unchanged global 20 s test limit. Vitest reported 72 workers spawned and total duration 268.06 s.
- EVIDENCE: exact trio `npx vitest run src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/main/dz23-mission-runtime-session.test.ts --maxWorkers=1 --no-file-parallelism --reporter=verbose` after local fixes | PASS, 3 files / 44 tests, exit code 0, duration 82.31 s. The full `dz23-mission-runtime-session.test.ts` file passed; cancellation/cleanup took 12.435 s. `runtime-bridge.test.ts` includes 35 s initialize timeout and caller-abort coverage; integration passed in 13.880 s.
- Independent read-only review of the timeout edit | PARTIAL: 35 s is plausible for the ~20 s nominal sum of startup and project-init MCP limits, with 15 s margin; caller signal remains combined; no broader timeout expansion recommended. Reviewer did not inspect all external HTTP endpoint timeout behavior or execute tests. The specific in-flight project-init abort test was subsequently added and passed in the trio.
- EVIDENCE: full `npm test -- --maxWorkers=4` after the 40 s timeout was applied only to the bounded 30 s cleanup test | PASS, 72/72 files; 634 passed, 1 skipped, exit code 0; 108.56 s. The global Vitest timeout remains 20 s. The runtime cleanup assertion was preserved.
- EVIDENCE: `npm run build` after the bridge timeout and focused-test changes | PASS, exit code 0 | Typecheck, production Vite renderer and Electron main/preload bundles; renderer output 1,351.39 kB (393.34 kB gzip).
- EVIDENCE: targeted `npx oxlint src/mcp/runtime-bridge.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/main/dz23-mission-runtime-session.test.ts` | PASS, exit code 0.
- NEXT: continue the broader V4.1 gates and whole-project integration audit. Remaining test/package limitations are recorded below; this slice is not a product release gate by itself.
- NOT_RUN: Windows packaging/installer and real Electron UI consent interaction.
- This slice does not change V4.1 matrix statuses. Raw diagnostic remains 0/132 index rows marked verified; this is not the official project percentage. Official progress remains `NOT_VERIFIED` pending G00 atomic denominator and evidence reconciliation.
- No Dyad code was copied or modified as part of this slice.

## Cross-runtime verification update — 2026-12-22

EVIDENCE: `integrations/provider-bridge`: `python -m pytest -q -p no:cacheprovider --basetemp <unique user temp directory>` | PASS, 320 passed, 2 skipped, exit code 0, 39.79s | A first run reached test completion but exited nonzero during shared Windows pytest temporary-directory cleanup (`PermissionError`); rerunning with a unique `--basetemp` completed cleanly. Existing pytest-asyncio configuration emits a deprecation warning about an unset fixture loop scope.

EVIDENCE: `integrations/agents-runtime`: `npm run test:contract` | PASS, 52 passed, 0 skipped, exit code 0, 21.13s | Covered MCP JSON-RPC/schema, HTTP authentication and scopes, rate limiting, shutdown, and `verify_model` cost-confirmation/no-network defaults. Test output verified that startup and read-only tools made no billable or networked provider call.

EVIDENCE: `integrations/agents-runtime`: `npm test` | NOT_RUN to completion; interrupted after no new test result was emitted for over a minute during slow persistence/recovery tests | Many ACP, authorization, process cleanup, mission lease/recovery and schema tests had reported PASS before interruption; no failure had been observed. No full-suite totals are claimed. Docker daemon checks did not return within the bounded shell observation; container integration tests are NOT_VERIFIED. Tests requiring the native Windows Job Object addon reported skips because the addon was unavailable in this process.

No provider inference, paid call, Docker image build/pull, commit, push, publication or deployment was performed in this update.

## Block status

- Root unit/integration suite and production build: PASS as recorded above for this checkout and test environment.
- AI Bridge Python suite: PASS for 320 tests; 2 tests skipped.
- Agent-runtime focused contract suite: PASS for 52 tests.
- Agent-runtime adaptive routing/escalation slice: PASS, 8 selected files / 42 tests, exit code 0, 142.07 s. Covered complexity classification thresholds and fail-closed inputs, least-cost eligible target, executor/reviewer separation, escalation eligibility, no-dispatch on unknown cost/verification, route audit failures, and bounded structured-output escalation. No paid provider was called; tests use local fixtures.
- Isolated agent-runtime bundle build/smoke: PASS, exit code 0 | Built a minimal validation copy of the current source with its own dependency tree linked read-only to the existing runtime dependencies; bundle emitted a 2.0 MB MCP entry, 118.8 kB verifier, and 25 third-party license notices. Smoke started the bundled verifier (failed closed with bounded receipt), connected MCP stdio, listed 39 tools, and found `mission_start`; no mission was dispatched. The existing `dist/dz23-runtime` in the project worktree was not overwritten. This verifies bundle startup and MCP discovery only, not installed CLI or provider execution.
- Agent-runtime complete suite: NOT_RUN to completion. Docker/native Windows execution remains unverified.
- Official GOAL/matrix completion percentage and ETA: NOT_VERIFIED. This block adds test evidence but does not close the canonical requirement denominator or prove all 131 V4.1 obligations.
- Branch remains `codex/v41-parallax-integration`; prior HEAD recorded above. This evidence edit is local and uncommitted.

## Sandbox module split and current build validation — 2026-12-22

EVIDENCE: `integrations/agents-runtime/npm run check` | PASS, syntax checked 275 JavaScript files, lint 0 problems, exit code 0. `src/sandbox.js` was reduced to 307 lines by moving Docker argument construction, endpoint policy and container execution/cleanup to `src/sandbox-docker.js` (254 lines); the public helper exports remain re-exported from `sandbox.js`.

EVIDENCE: `integrations/agents-runtime/node --test test/dashboard-sandbox-420.test.js` | PASS, 17 passed, 0 failed, 6 skipped, exit code 0, 260.40 s. Docker daemon/container cases were skipped and remain NOT_VERIFIED.

EVIDENCE: root `npm run build` | PASS, exit code 0: all root TypeScript checks, Vite production build and Electron main/preload bundle.

EVIDENCE: `git diff --check` | exit code 0 (CRLF normalization warnings only).

No Docker image was pulled/built, no provider call was made, and no commit/push occurred. This is local evidence only; it does not close the full runtime suite, Windows native isolation, real CLI execution, G00 denominator or G11 homologation.
