# MCP workspace inspection — 2026-12-20

## Scope

Added external Parallax MCP tools for `workspace_read`, `workspace_search`, and `git_readonly`. Calls are tied in Electron main to a registered project whose canonical directory matches the workspace selected through the trusted Parallax UI. The local bridge accepts only bounded tool arguments, delegates through the existing runtime grant, and strips the absolute workspace root from read/search responses. Git operations remain restricted to `status`, `diff`, `log`, and `show`.

This uses existing DZ23 runtime capabilities; no xKCode binary or source was copied. The transferable xKCode idea is a shared host with explicit, capability-scoped adapters. Project MCP read access still requires the owner to select that exact registered workspace in the running desktop app.

## Verification

Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`  
Branch: `codex/v41-parallax-integration`  
HEAD at verification: `8d431417d46bc350cce8addaf9552b6593a90d49` (uncommitted worktree changes are present).

- `npx vitest run src/mcp/packaging.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 4 files / 29 tests, exit 0.
- `npm test -- --maxWorkers=4` — PASS, 57 files / 479 passed / 1 skipped / 0 failed, exit 0. The first run exposed a stale MCP package tool list; the manifest was updated and the full suite was rerun successfully.
- `npm run typecheck` — PASS (also run by `npm run build`), exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, Vite renderer plus Electron main/server/preload bundles, exit 0.
- `git diff --check` — PASS, exit 0; Git reports existing line-ending normalization warnings in other modified files.

## Limits

- These are local source/build tests. No installed Parallax app, live external MCP client, project workspace or real CLI/provider was used for this slice.
- Main-process selected-project binding is covered by code inspection, not a dedicated Electron integration test in this block.
- Independent subagent review was not obtained: the session reported its active-agent thread limit was reached. Local review is not equivalent to independent review.
- The V4.1 matrix has not yet been atomically mapped to this feature. Keep all 131 IDs `NOT_VERIFIED`; do not claim a matrix percentage increase from this slice.
- No commit, push, GitHub CI, publish or deployment was performed.
