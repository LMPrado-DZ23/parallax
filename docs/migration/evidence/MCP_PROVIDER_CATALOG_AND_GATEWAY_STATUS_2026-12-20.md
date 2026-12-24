# MCP provider catalog and aggregate gateway status — 2026-12-20

## Scope

Added two read-only MCP operations over the existing local AI Bridge sidecar:

- `provider_catalog` returns bounded provider preset IDs and labels, auth mode, protocol, and suggested model IDs/labels.
- `provider_gateway_status` returns only running state, aggregate request/error counts, average latency, and uptime.

Electron main calls the sidecar's existing `catalog` and `get_metrics` actions. The desktop loopback bridge validates the result and constructs an allowlisted public projection. Catalog metadata does not establish that a provider is reachable, authenticated, or capable of inference. Gateway status does not expose per-provider/model breakdowns, ports, prompts, events, credentials, provider URLs, descriptions, or environment variable names. Neither operation makes an inference request.

## Verification

- Focused provider catalog, gateway status, MCP server, packaging, bridge client, and sidecar integration tests: **PASS**, 36 tests across 6 files, exit code 0.
- Full local suite: **PASS**, 59 test files; 498 passed, 1 skipped, 0 failed; exit code 0; duration 224.24s.
- `npm run lint`: **PASS**, exit code 0.
- `npm run typecheck`: **PASS**, exit code 0.
- `npm run build`: **PASS**, exit code 0.
- `git diff --check`: **PASS**, exit code 0; Git emitted line-ending normalization warnings for existing mixed LF/CRLF files.

Tests include adversarial sidecar fields and assert that private URLs, environment variable names, per-provider/model metrics, ports, prompt/event data and credentials do not appear in the public response. Sidecar integration tests use a local test process and fixtures; no external provider or paid inference was used.

## Provenance and limits

Commands ran against source checkout `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`, branch `codex/v41-parallax-integration`, starting HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. The worktree has substantial pre-existing uncommitted changes; they were preserved. The `node_modules` path is a junction to `C:\Users\lmpra\Documents\Codex\dyad\parallax-inventory\node_modules`. Direct dependency versions match the current worktree lockfile, but test/build tool implementations resolve through that shared directory; no clean dependency install was performed. This is source-checkout verification, not verification of the installed desktop app or a distributable installer.

No external provider request, MCP host end-to-end session, independent reviewer, commit, push, or CI run was performed. The canonical V4.1 matrix remains **0/131 verified, 131 pending**; this block is not mapped atomically to matrix IDs and promotes no requirement. G00 reconciliation remains open.

## Changed files in this block

- `src/main/dz23-mcp-runtime-bridge.ts`
- `src/main/index.ts`
- `src/main/dz23-mcp-runtime-bridge.test.ts`
- `src/mcp/runtime-bridge.ts`
- `src/mcp/runtime-bridge.test.ts`
- `src/mcp/runtime-bridge.integration.test.ts`
- `src/mcp/server.ts`
- `src/mcp/server.test.ts`
- `src/mcp/packaging.test.ts`
- `mcpb/manifest.json`

## Next work

Continue with the next independent local integration slice. Before any matrix progress update, reconcile every requirement ID atomically against the canonical V4.1 criteria and its required evidence; keep provider authentication/inference and installed-app validation pending until actually exercised under the approved cost and access constraints.
