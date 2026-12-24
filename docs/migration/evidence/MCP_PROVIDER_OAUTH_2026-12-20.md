# MCP provider OAuth control — 2026-12-20

## Scope

Added owner-confirmed MCP operations for beginning and cancelling the desktop's existing local OAuth/PKCE provider flow. This is control-plane wiring, not provider inference or proof that an external OAuth login succeeds.

The controller checks that the provider is configured for OAuth, requires a native Parallax confirmation, validates the returned authorization URL against the existing allowlist, opens it through the desktop shell, and keeps URL/state/credentials out of MCP results. Cancellation is bound to the request that started the flow. Requests receiving `already_pending` are explicitly non-cancelable. Request-ID idempotency lives in memory for the current desktop session; it does not survive an app restart.

## Verification

- `npm test -- --maxWorkers=4 src/main/dz23-mcp-provider-oauth.test.ts src/mcp/server.test.ts src/mcp/packaging.test.ts` — PASS, 3 files, 27 tests, exit 0.
- `npm test -- --maxWorkers=4` — PASS, 58 files, 488 passed, 1 skipped, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run build` — PASS, Vite renderer and Electron main/server/preload bundles built, exit 0.
- `git diff --check` — PASS, exit 0; Git emitted only line-ending conversion warnings for pre-existing broad worktree changes.

## Review and limits

- Two prior independent reviewers identified concurrency/ownership, `already_pending` idempotency, restart semantics and packaging-contract coverage gaps. The controller now reserves providers before awaiting, serializes cancellation, records `already_pending` by request ID with `cancelable:false`, and the MCP/packaging tests assert the schemas and descriptions.
- A further independent review of this final diff was not available because the session reached its active-agent thread limit. This remains NOT_VERIFIED.
- No real OAuth provider flow, browser authorization, credential exchange, inference, or external provider call was run. Runtime integration and real-host behavior remain NOT_VERIFIED.
- This evidence does not promote any GOAL V4.1 matrix row. The canonical 131-row matrix remains NOT_VERIFIED pending atomic mapping and its full acceptance evidence.

## Provenance

- Repository: Parallax local integration checkout.
- Branch: `codex/v41-parallax-integration`.
- HEAD at verification: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Working tree remains broadly dirty from prior integration work; no commit or push was made in this block.
