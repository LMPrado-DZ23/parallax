# Local store IndexedDB recheck — 2026-12-23

## Scope

Handle the Vitest uncaught `ReferenceError: indexedDB is not defined` raised by the debounced Zustand persistence flush in the Node test environment. The normal Electron renderer path still uses IndexedDB when the global exists.

## Change

`src/renderer/src/store/index.ts` now checks whether IndexedDB exists before reading, scheduling, flushing, or deleting persisted values. The write call is also placed behind a promise boundary so synchronous exceptions from `idb-keyval` reach the existing error handler.

## Evidence

- `npm exec vitest -- run src/renderer/src/components/settings/ProviderBridgePanel.test.ts --maxWorkers=1` — PASS, 1 file / 3 tests, exit 0; no uncaught IndexedDB error.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `git diff --check` — PASS, exit 0; existing CRLF/LF warning in `src/main/index.ts` only.
- Isolated stress/timeout checks — PASS individually: CLI startup failure case (1 test), CLI opt-in version-check persistence case (1 test), SQLite mission snapshot read-only case (1 test), and bounded mission-status case (1 test). Each command used `--maxWorkers=1`; skipped test counts were 93, 93, 16, and 16 respectively.

## Full-suite observations

- `npm test -- --maxWorkers=4` before this change: 75/82 files passed; 703 passed, 11 failed, 2 skipped; two unhandled errors. Most failures were timeout/cleanup errors under the full run. One SQLite `-shm` digest differed in the suite, but its focused test passed independently.
- `npm test -- --maxWorkers=4 --no-isolate` before the IndexedDB change: 80/82 files passed; 711 passed, 3 failed, 2 skipped; one unhandled IndexedDB error remained. Two MCP operations timed out under aggregate load; their focused checks passed independently.
- A post-change `--no-isolate` rerun was stopped after `src/renderer/src/store/cli-scan.test.ts` reported four failures because `localStorage` was undefined while tests shared worker globals. This run is not a valid full-suite result and does not supersede either completed aggregate result.
- `npm test -- --maxWorkers=2` after this change — FAIL, 78/82 files; 707 passed, 7 failed, 2 skipped; no uncaught IndexedDB error. The failures were timeouts/cleanup in `agent-runtime-host.test.ts`, `chatgpt.test.ts`, `dz23-mcp.test.ts`, and `dz23-mission-runtime-session.test.ts`. Vitest reported 82 isolated workers and 723.50 s total duration. Focused tests for the CLI startup case, CLI version-check case, SQLite snapshot, and bounded MCP status each passed separately, so aggregate subprocess timing remains unresolved rather than waived.

## Status and limits

The local storage error was observed in the aggregate run and did not recur in the focused renderer suite or the completed post-change aggregate run. A separate ChatGPT sign-in cancellation defect was subsequently fixed and documented in `LOCAL_CHATGPT_SIGNIN_CANCELLATION_FIX_2026-12-23.md`; its focused and complete file suites pass. The post-change aggregate test gate is still `FAIL`, not release-ready. MCP and runtime subprocess timing under aggregate load remains unresolved. This evidence does not establish overall project completion or a GOAL V4.1 requirement percentage. No commit or push was made.

## Checkout

- Branch: `codex/v41-parallax-integration`
- HEAD: `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19`
- Dirty worktree was preserved.
