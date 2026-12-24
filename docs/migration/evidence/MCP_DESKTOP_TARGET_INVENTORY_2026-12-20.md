# MCP inference destination inventory — 2026-12-20

## Change

Added the read-only MCP tool `desktop_targets`. It asks the existing AI Bridge sidecar for the state of the three supported destinations (Claude Code, Claude Desktop and Codex Desktop), then returns only bounded IDs, display names, protocol, detected-installation/profile state and local-gateway connection state. The runtime bridge drops icons, filesystem details, ports and any unexpected fields. It requires all three distinct expected IDs and rejects malformed or partial inventories. It does not connect, disconnect, authenticate or edit a destination.

## Evidence

- Focused suite: `npm test -- --maxWorkers=2 src/main/dz23-mcp-runtime-bridge.test.ts src/main/provider-bridge-host.integration.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts src/mcp/packaging.test.ts` — PASS, 6 files, 34 tests, exit 0.
- Real local sidecar integration: `npm test -- --maxWorkers=1 src/main/provider-bridge-host.integration.test.ts --reporter=verbose` — PASS, 2/2 tests. The isolated Python service and the existing Windows sidecar executable both returned their local integration checks; the Python integration exercised `desktopTargets()` without editing destination configuration. Python `flask` and `httpx` imports were available.
- Full suite: `npm test -- --maxWorkers=1` — PASS, 58 files, 490 passed, 1 skipped, exit 0. The earlier parallel run had one 20-second mission-test timeout; that test passed 27/27 when isolated, and the serial full run passed.
- `npm run lint` — PASS. `npm run typecheck` — PASS. `npm run build` — PASS for the current worktree source (Vite renderer, Electron main, server and preload).
- Direct dependency provenance check: all 31 direct package versions resolved from `package-lock.json` matched the versions available to this checkout.

## Important provenance limitation

The checkout's `node_modules` is a Windows junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`. Thus test and build entry points and source files were run from this worktree, while installed package implementations (including Vitest) were resolved through that shared directory; `npm ls --depth=0` also reports many unrelated packages as extraneous. No dependencies were installed or changed. This is not a test of the separately installed Parallax desktop application. A clean dependency installation/build and a launched packaged artifact from this branch remain NOT_VERIFIED.

## Limits and release status

- The tool's loopback runtime bridge and real local sidecar were exercised. MCP was tested through the repository's in-memory MCP client, not Claude Desktop, Claude Code or Codex Desktop as installed hosts.
- Destination connection, rollback, model streaming and authentication remain outside this read-only block and are NOT_VERIFIED.
- No GOAL V4.1 matrix row is promoted: G00 reconciliation and atomic requirement links are still open; all 131 IDs remain `NOT_VERIFIED`. No provider call, external cost, commit, push or CI was made.
- Branch: `codex/v41-parallax-integration`; base HEAD observed: `8d431417d46bc350cce8addaf9552b6593a90d49`. Changes remain uncommitted in the preserved dirty worktree.
