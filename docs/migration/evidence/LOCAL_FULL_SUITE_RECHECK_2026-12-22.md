# Focused full local verification — 2026-12-22

## Scope

Local, no-provider verification of the current Parallax unification worktree. Base revision before this evidence record: `7c0cb009eb6fc68646f424341222749fa629ca74`, branch `codex/v41-parallax-integration`. The working tree already contained extensive user/project changes; no unrelated files were staged or reset.

## Results

- Parallax full Vitest suite: `npm test -- --maxWorkers=4 --testTimeout=60000` — PASS, exit 0, 599 passed, 1 skipped, 0 failed, 600 tests, 270.83 s. Default 69-worker execution was resource-sensitive and had three failures; the affected cases passed in isolation, and the complete suite passed with four workers. Do not claim the default worker configuration is green.
- Parallax build: `npm run build` — PASS, exit 0; renderer (2,641 modules), Electron main/server/preload bundles produced.
- Parallax typecheck: `npm run typecheck` — PASS, exit 0 after the staged-proposal title sanitization change.
- Parallax lint: `npm run lint` — PASS, exit 0 after replacing a control-character regex with explicit code-point handling.
- Focused staged proposal projection test: `npm test -- --maxWorkers=1 src/main/dz23-mcp-staged-proposals.test.ts` — PASS, exit 0, 4/4 tests. Includes control-character sanitization.
- Agents runtime serial suite: `npm test -- --test-concurrency=1` in `integrations/agents-runtime` — PASS, exit 0, 1,044 passed, 30 skipped, 0 failed, 1,074 total. Skips include native Windows Job Object/N-API dependent cases and one POSIX-only process cleanup case.
- AI Bridge suite: `python -m pytest -q --basetemp C:\Users\lmpra\AppData\Local\Temp\pb-dz23-full-20261222-v2` in `integrations/provider-bridge` — PASS, exit 0, 301 passed. The short explicit temp root avoids a Windows path/cleanup issue observed with the default temp location.
- Runtime package smoke: `npm run check:agents-runtime-bundle` — PASS; verifier fails closed, MCP lists 39 tools, `mission_start` is discoverable, and no mission was dispatched.
- Browser smoke: local Vite page rendered with zero console errors and no external network activity. Web mode explicitly reports mission execution as desktop-only; this does not prove desktop mission execution or provider OAuth end-to-end.

## Requirement accounting

`outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv` still contains 132 unique rows, all `NOT_VERIFIED`, with no populated `ID atômico vinculado`. Existing crosswalks are analytical drafts and are not approved equivalences. Therefore this test record does not promote any requirement status.

Raw matrix count remains 0/132 verified (0%, 132 pending). Official functional progress remains `NOT_VERIFIED`; ETA remains `NOT_VERIFIED` days because G00 has not frozen the semantic atomic denominator and applicability. Passing suites do not substitute for requirement-specific acceptance evidence, real-host coverage, independent review, or the remaining G00 decisions.

## External actions

No provider call, additional spend, push, publication, deploy, release, merge, or repository deletion occurred.

## Follow-up: stable default worker cap — 2026-12-22

- Before the config change, full suite with the default worker setting had three resource-sensitive failures; with `--maxWorkers=4` and the existing 20 s test timeout, the full suite passed (600 passed, 1 skipped, 0 failed; 150.64 s).
- Added `maxWorkers: 4` to the Vitest project configuration. Re-ran the exact default CI command `npm test` with no CLI overrides: PASS, exit 0, 69 test files passed, 600 tests passed, 1 skipped, 0 failed, 141.56 s.
- This setting removes the environment-dependent worker oversubscription observed locally; it does not change acceptance criteria or skip tests. The skipped test remains the same existing test.
- Requirement accounting remains unchanged: 0/132 matrix rows verified. This reliability fix is not a functional requirement promotion.

## Windows native runtime verification — 2026-12-22

- `npm run build:agents-runtime-native` — PASS, exit 0; MinGW target `x86_64-pc-windows-gnu`; packaged Windows x64 addon at `integrations/agents-runtime/native/prebuilds/win32-x64/dz23_workspace_napi.node`, 22,121,733 bytes.
- `npm run check:agents-runtime-native` — PASS, exit 0. N-API workspace race check: 20 swaps, native/API read/list/search counts 22, zero outside leaks. Workspace smoke denied traversal, symlink, hardlink, size-limit and root-symlink cases. Process smoke confirmed descendant termination and zero active Job Object processes.
- Focused Windows runtime tests with `DZ23_WORKSPACE_BACKEND=native`, `DZ23_WORKSPACE_NATIVE_ADDON` and `DZ23_WINDOWS_JOB_ADDON_PATH` set: 32 passed, 5 skipped, 0 failed (37 total). Skips are platform-specific or deliberately forbidden spawn-injection cases. Account-provider CLI tests under this configuration: 16 passed, 0 skipped, 0 failed.
- The first broad run set `DZ23_WORKSPACE_BACKEND=native` globally. It produced 20 failures because unrelated JS-backend tests correctly reject that mode. That run is invalid as a suite result and is not counted as product evidence. Re-running the affected 92 tests serially with only the native addon path configured (workspace backend left at its default) passed 92/92, including Docker, sandbox approval, workspace, HTTP, and CLI cases.
- Updated `test/cli-process.test.js` test helper to call `cancelStartupAndWait` when native process startup has not yet produced a PID, and `terminateJobAndWait` after PID assignment. This matches the native child's actual startup/termination contract and prevents a test-only cleanup race.
- Final full runtime suite, exact command `npm test -- --test-concurrency=4` in `integrations/agents-runtime`, with only `DZ23_WORKSPACE_NATIVE_ADDON` and `DZ23_WINDOWS_JOB_ADDON_PATH` set (no `DZ23_WORKSPACE_BACKEND=native`): PASS, exit 0, 1,074 tests, 1,064 passed, 10 skipped, 0 failed, 1,188,071 ms. The suite included Docker-backed patch staging/timeout/ACP tests, sandbox approval, CLI timeout/cancellation, Windows native process adapter, filesystem and SQLite recovery. Native workspace backend was exercised separately in the focused native test run above; the complete suite retained the default workspace backend.
- These tests and local native smoke do not prove the full G00 atomization/equivalence gate, all supported host/runtime combinations, independent review, or release readiness. V4.1 matrix count is unchanged at 0/132 verified; official progress and ETA remain NOT_VERIFIED.
- No paid provider call, additional spend, push, publication, deploy, merge, or release occurred.
