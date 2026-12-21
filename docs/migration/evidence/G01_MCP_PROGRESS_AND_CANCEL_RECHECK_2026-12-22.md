# G01 — MCP progress and cancellation recheck

Date: 2026-12-22
Worktree branch: `codex/v41-parallax-integration`
Worktree HEAD at validation start: `8d431417d46bc350cce8addaf9552b6593a90d49`
State: `PARTIAL`; G01 remains `NOT_VERIFIED`.

## Corrected cancellation evidence

An independent review initially reported that concurrent stdio `notifications/cancelled` had no regression test. Inspection found an existing test in `integrations/agents-runtime/test/hardening-runtime.test.js` (test name: `stdio answers quick requests while a slow one runs and suppresses a cancelled response`). It sends a cancellation frame while another request is in flight, asserts the request signal is aborted, and asserts the cancelled response is suppressed.

Reproduction:

- Integrated runtime: `node --test test/hardening-runtime.test.js` in `integrations/agents-runtime` — PASS, 13/13, exit 0.
- Clean DZ23 source snapshot: same command in `source-dz23-current` — PASS, 13/13, exit 0.

This proves the tested in-memory stdio implementation in both trees. It does not prove HTTP cancellation notifications, full external-client behavior, or that every tool honors cancellation safely.

## Parallax progress notification coverage added

Added a public MCP integration test that calls `ask_models` with `_meta.progressToken`, registers the SDK `ProgressNotificationSchema` handler, and checks that emitted notifications preserve the request token and valid progress bounds.

- `npm test -- --run src/mcp/server.test.ts -t "sends MCP progress notifications"` in Parallax worktree — PASS, 1 passed, 13 skipped, exit 0.
- Before the added case, `npm test -- --run src/mcp/server.test.ts` passed 13/13, exit 0. That suite checked partial results and job stop behavior, but did not assert progress notifications.
- After adding the case, `npm run typecheck` in the Parallax worktree — PASS, exit 0.
- Integrated runtime regression selection (`account-status-compat.test.js`, `schema.test.js`, `mcp.test.js`, `hardening-runtime.test.js`) — PASS, 32/32, exit 0.
- `rtk git diff --check` — PASS, exit 0.

This verifies a local SDK client against the Parallax MCP server using the repository's mock LLM service. It is not a test against Claude Desktop, Codex Desktop, Gemini CLI, or another external MCP client.

## Remaining gaps

- HTTP cross-request cancellation remains **NOT_VERIFIED / unsupported by the current stateless transport**. Closing the initiating HTTP connection aborts its own request signal; that is not equivalent to receiving a cancellation notification from another request.
- A prototype mapped MCP request IDs to controllers by authenticated bearer identity and passed a local regression test. Independent security review found that separate clients holding the same bearer share one identity and can cancel each other's requests when IDs collide. That prototype and its test were removed before retaining the change. The temporary test run (11/11) is not current-state evidence.
- Safe protocol-level cancellation across separate HTTP requests needs a client/session binding with a defined lifecycle. The current server explicitly has no MCP HTTP session and must not treat a shared bearer identity as a unique client session.
- Current state after removing the prototype: `node --test test/jsonrpc.test.js` — PASS, 10/10, exit 0; `node --test test/http-security.test.js` — PASS, 20/20, exit 0; `npm run typecheck` in Parallax — PASS, exit 0; `rtk git diff --check` — PASS, exit 0.
- DZ23 MCP tool calls do not demonstrate progress-token notification emission; Parallax's public MCP progress path does.
- Parallax `ask_models`/`group_discussion` job tracking is in-memory and has no demonstrated restart recovery. DZ23 durable mission state is a different job flow.
- The `patch_validate` input break documented in `G01_MCP_SCHEMA_CROSSWALK_2026-12-22.md` remains unresolved as a client migration/parity issue; the independent approval control remains enabled.

The V4.1 G01 acceptance criterion covers all MCP/CLI/client operations, schema negotiation, errors, progress, cancellation and clients. Therefore G01 is still `NOT_VERIFIED` and the overall matrix is unchanged at 0/132 verified.

## Current worktree revalidation — 2026-12-22

Re-ran the focused Parallax MCP/runtime host checks from the current worktree at HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`:

- `npm run typecheck` — PASS, exit 0.
- `npx vitest run src/main/agent-runtime-host.test.ts src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts` — PASS, 4 files, 49/49 tests, exit 0.

These results validate the current local contracts and controlled callback paths. They do not close external-client interoperability, real Electron confirmation UX, live ACP execution or restart recovery. The canonical V4.1 matrix is stored outside this worktree at `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`; reading it with the required semicolon delimiter found 132 rows and 132 `NOT_VERIFIED` states. No matrix item is promoted by this focused test run, so the verified-requirement progress remains 0/132 (0%).

## Full-suite packaging regression and correction — 2026-12-22

The first full `npm test` run exposed a real packaged-tool parity failure: `mcpb/manifest.json` declared 32 tools while the public server and bundled server exposed 50. The package test's expected list was stale as well. Updated the MCPB manifest with the 18 missing tool declarations and updated the expected server tool inventory. The declarations use names and bounded descriptions; runtime schemas and authorization remain enforced by the MCP server.

- Before correction: `npm test` — FAIL, 1 failed / 68 passed files; 1 failed / 598 passed / 1 skipped tests. `src/mcp/packaging.test.ts` identified missing budget reconciliation, memory lifecycle, mission lease/staged proposal, and mission reconciliation/redrive tools in the MCPB declaration.
- After correction: `npx vitest run src/mcp/packaging.test.ts` — PASS, 7/7, exit 0.
- After correction: `npm run typecheck` — PASS, exit 0.
- After correction: `npm test` — PASS, 69/69 files, 599 passed, 1 skipped, exit 0.
- `npm run build:plugin` — PASS, generated `plugins/parallax/server/parallax-mcp.cjs` (1,083 KB) and third-party notices.
- `npx vitest run src/mcp/packaging.test.ts` — PASS, 7/7, exit 0; this test builds a temporary server bundle from the current source and runs it over stdio. It does not execute the committed bundle file itself.
- `git diff --check` — PASS, exit 0; Git reports existing CRLF/LF normalization warnings in other modified worktree files.

This closes the observed declaration parity defect for the tested local MCPB manifest and server inventory. It does not prove installation or behavior in Claude Desktop or another external client. The V4.1 matrix remains 0/132 verified because its requirements are broader than this test. No commit, push, publication or external provider call was made.
