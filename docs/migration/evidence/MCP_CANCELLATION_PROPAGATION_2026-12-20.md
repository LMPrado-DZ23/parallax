# MCP cancellation propagation — 2026-12-20

## Finding

A read-only review identified that MCP mutations for destination changes, OAuth, and missions did not forward the MCP request signal to the local desktop bridge. A caller could cancel while a native consent dialog was open; after a later owner approval the operation could still proceed.

## Change

- MCP tool handlers now pass `RequestHandlerExtra.signal` into the runtime bridge client.
- The runtime bridge combines caller cancellation with its existing request timeout and aborts its loopback HTTP fetch.
- The Electron loopback bridge creates a request-scoped `AbortController` and aborts it if the request or response connection is terminated before completion.
- Destination and OAuth controllers check cancellation before presenting/continuing owner-confirmed operations and after confirmation. The Electron mission start, pause, resume, and cancel handlers check cancellation before proceeding after consent; an ACP runtime created while cancellation arrives is closed before a job is started.
- Closed HTTP responses are not written to after client disconnect.

## Evidence

- Focused Vitest: `npm exec vitest -- run src/mcp/server.test.ts src/mcp/runtime-bridge.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/dz23-mcp-desktop-target.test.ts src/main/dz23-mcp-provider-oauth.test.ts` — PASS, 5 files / 47 tests, exit 0.
- Full Parallax Vitest: `npm test` — PASS, 59 files / 505 passed / 1 skipped / 0 failed, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS; Vite transformed 2,639 modules and Electron main/server/preload bundles completed, exit 0.
- Tests exercise MCP client abort propagation, loopback HTTP disconnect propagation, and ensure destination/OAuth actions do not run when cancellation arrives while confirmation is open. No provider or external CLI was called.
- Working tree remains on branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`. No commit, push, CI, publish, or deploy.

## Limits and remaining audit findings

- This verifies cancellation before a consent-gated local side effect begins. It cannot undo a side effect already submitted to another process/service after consent. For an already-started mission, effect reconciliation remains governed by the mission receipt/session flow.
- Five fresh agents performed read-only static reviews. Other concrete findings remain open: AI Bridge's prior `activate_target` workflow is not exposed by its Parallax service; mission runtime shutdown does not explicitly settle dispatched jobs; and the Windows native addon/prebuild and installed-Electron post-package smoke are absent/unverified in this checkout. These findings do not indicate this MCP fix failed and were not promoted as verified matrix requirements.
- Canonical V4.1 matrix is outside this repository at `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv`; it still has 131 IDs, all `NOT_VERIFIED`. No matrix row is promoted by this block.
