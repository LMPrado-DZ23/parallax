# Parallax V4.1 — focused MCP regression recheck

- Repository: Parallax destination worktree
- Branch: `codex/v41-parallax-integration`
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`
- Scope: local automated checks for DZ23 MCP host, public server contracts and runtime bridge.

## Evidence

- Command: `npm test -- --maxWorkers=2 src/main/dz23-mcp.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts`
- Result: PASS, 4 test files, 52 tests, exit code 0; Vitest duration 38.43s.
- No live provider call, paid request, installed-app test or external MCP-client transcript was performed.
- `git diff --check`: PASS, exit code 0 (Git emitted existing CRLF normalization warnings on modified files).

## Requirement impact

This recheck provides current regression evidence for a portion of G01/U03/U16 MCP host and bridge behavior. It does not prove the full acceptance criteria: source-to-destination function parity, real-client transcripts, all transports, permission matrix, crash recovery, or installed package behavior remain unverified. No matrix status is promoted by this test alone.

## Embedded DZ23 runtime recheck

- Command (from `integrations/agents-runtime`): `npm test -- test/mcp.test.js test/mission-task-reconciliation.test.js test/mission-dlq-redrive.test.js test/verify.test.js test/jsonrpc.test.js`
- Result: PASS, 80 tests, 0 failed, exit code 0; duration 41.19s.
- This verifies tested embedded runtime MCP paths and negative cases in repository tests. It does not prove the separate Parallax public MCP tool catalog exposes these operations, nor installed-package/user-interface reachability or real-provider behavior.
