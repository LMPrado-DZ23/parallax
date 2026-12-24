# MCP desktop destination control — 2026-12-20

## Change

Added one MCP action `desktop_target_action` for requesting `connect` or `disconnect` of Claude Code, Claude Desktop or Codex Desktop to/from the local inference gateway. The Electron main process checks the target's installed/connected state, asks through a native Parallax confirmation, rechecks state after the dialog, then calls the AI Bridge sidecar's existing connect/restore operation. A missing main window or dismissed dialog denies the operation. The controller serializes actions per destination and request ID; retries in the current process return the same terminal result. It omits sidecar ports and errors from MCP responses.

## Verification

- Focused suite: `npm test -- --maxWorkers=2 src/main/dz23-mcp-desktop-target.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts src/mcp/packaging.test.ts` — PASS, 6 files, 39 tests.
- Full suite: `npm test -- --maxWorkers=1` — PASS, 59 files, 497 passed, 1 skipped, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run build` — PASS; renderer, Electron main, server and preload bundles built, exit 0.
- `git diff --check` — PASS; Git emitted line-ending conversion warnings on existing worktree files, no whitespace errors.

Tests cover explicit confirmation, declined confirmation, state change while the dialog is open, an uninstalled destination, repeated IDs, conflicting actions, input rejection, local bridge validation and MCP packaging. Action paths use callbacks in tests; no real destination profile was connected or restored in this block.

## Limits

- The server/MCP path was exercised with the repository's in-memory MCP client, not installed Claude/Codex hosts.
- The native Electron dialog was integrated in `src/main/index.ts`, but was not triggered in a live desktop session. No real profile mutation or rollback was performed.
- Independent final review is still pending due the session's active-agent thread limit. No V4.1 matrix row is promoted; G00 atomic reconciliation remains open and all 131 matrix IDs are `NOT_VERIFIED`.
- Test/build dependency caveat remains: this checkout's `node_modules` is a junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`; all 31 direct dependency versions match this checkout's lockfile, but no isolated dependency install was done. No package was installed.

## Provenance

- Checkout: `work/parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- Base HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- No actual provider call, desktop target action, commit, push, CI, publication or deploy was performed.
