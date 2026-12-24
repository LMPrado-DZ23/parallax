# MCP AI Bridge provider inventory — 2026-12-20

## Scope

Added `provider_inventory` to the Parallax MCP server and package manifest. Electron main reads the existing AI Bridge `state` operation through the private sidecar control channel; this does not contact a model or start OAuth. The loopback bridge validates and projects the response to provider names, auth kind, protocol, models and non-secret configured/connected booleans. It removes provider URLs, environment variable names, OAuth account identifiers and credentials. An inactive/stale selected model is represented through `active_model_available` rather than failing the whole inventory.

The MCP result describes local configuration status only. It does not prove a credential works, establish provider authorization, prove inference, or make an OAuth/CLI route available.

## Verification

Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`  
Branch: `codex/v41-parallax-integration`  
HEAD during this work: `8d431417d46bc350cce8addaf9552b6593a90d49`; the block is uncommitted and shares a worktree with earlier local changes.

- `npx vitest run src/mcp/packaging.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 5 files / 30 tests, exit 0.
- `npm test -- --maxWorkers=4` — PASS, 57 files / 479 passed / 1 skipped / 0 failed, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, renderer and Electron main/server/preload bundles, exit 0.
- `git diff --check` — run at checkpoint; pass/fail recorded in `GOAL_PROGRESS_STATUS.md`.

Tests include malicious fixture fields for an OAuth account id, access token and private base URL and assert that none appear in MCP output. The loopback integration test uses a fixture; no real account, provider request, model call or billable operation was used.

## Limits

- No live provider or OAuth authentication was exercised. The inventory is not provider verification.
- MCP does not yet expose all AI Bridge operations, OAuth lifecycle, proxy controls, inference streaming, provider edits or desktop connection operations. G01/H13/H14 and U07 remain open.
- No real external MCP host was used in this block.
- No matrix ID is promoted: the 131 V4.1 IDs remain `NOT_VERIFIED` pending exact atomic linkage and full acceptance evidence.
- No independent reviewer, commit, push, GitHub CI, publication or deployment was performed.
