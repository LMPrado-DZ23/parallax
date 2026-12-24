# MCP mission state continuity — 2026-12-20

## Scope

Strengthened the Parallax MCP/runtime-bridge integration test so an ACP mission started through `mission_start_acp` is subsequently visible through `mission_list` and `mission_status`, and its pause, resume, and cancel operations update the same fixture state observed by `mission_status`.

## Evidence

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- Base `HEAD`: `8d431417d46bc350cce8addaf9552b6593a90d49`; this evidence concerns uncommitted working-tree changes and does not attribute them to that commit.
- Changed test: `src/mcp/runtime-bridge.integration.test.ts`.
- Test SHA-256: `724240BD7E2163E48D4BEE24DF1096A575FBD4D1E02C12014F981E0811AED7E4`.
- Static wiring inspected: `src/renderer/src/components/Dz23Missions.tsx:568` calls the preload mission start; `src/preload/index.ts:126` routes it to `dz23:missions:start-acp`; `src/main/index.ts:730-732` and `src/main/index.ts:1651` both call `startDz23AcpMission`. MCP list/status callbacks at `src/main/index.ts:1643-1649` use the same project-scoped runtime state directory.
- `npx vitest run src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts --reporter=dot` — 2 files, 13 tests passed, exit 0.
- `npm run typecheck` — all three TypeScript projects passed, exit 0.
- `git diff --check` — exit 0; Git printed line-ending normalization warnings for other pre-existing dirty files.

## Limits

The integration test uses injected in-process mission callbacks and an in-memory MCP transport. Static wiring shows that the Electron renderer and MCP host call the same ACP start function and read the same project-scoped state store; this was not exercised together in a live Electron integration test. The test does not prove real CLI execution, process isolation, consent UI, restart recovery, or installed-package behavior. This evidence does not promote U03 or any V4.1 matrix row. The canonical matrix still requires G00 reconciliation and full row acceptance evidence.

No provider calls, external costs, commit, push, CI run, or installed-app mutation occurred.
