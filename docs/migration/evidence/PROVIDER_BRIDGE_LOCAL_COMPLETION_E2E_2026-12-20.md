# Provider Bridge local completion integration — 2026-12-20

## Change

Extended `src/main/provider-bridge-host.integration.test.ts` with a deterministic end-to-end completion through the real local Python sidecar and its authenticated loopback proxy. The test creates a temporary provider profile with a synthetic key and sends the completion to an ephemeral HTTP server bound only to `127.0.0.1`.

The fixture records and asserts the exact authorization header, model identifier, and user message received by the local upstream. The host must return the expected response text and token usage. Cleanup removes the temporary provider through the service and closes the fixture server in `finally`; the isolated user-data directory and host are also cleaned by the outer `finally`.

## Verification

- `npx vitest run src/main/provider-bridge-host.integration.test.ts --reporter=verbose`: **PASS**, 2/2. Both the real Python sidecar test (including the loopback completion) and the built Windows sidecar test ran and passed; exit 0.
- `npm test -- --maxWorkers=1`: **PASS**, 59 files, 507 passed, 1 skipped, 0 failed (508 total); exit 0; duration 172.00 s.
- `npm run typecheck`: **PASS**, renderer, Node and MCP TypeScript projects; exit 0.
- `npm run lint`: **PASS**, `oxlint src scripts`; exit 0.
- `npm run build`: **PASS**, typecheck, Vite production renderer build (2,639 modules), Electron main/preload and server bundles; exit 0.
- `python -m pytest -q --basetemp C:\Users\lmpra\AppData\Local\Temp\parallax-provider-bridge-pytest-20261220-0645` from `integrations/provider-bridge`: **PASS**, 279 passed; exit 0. The first run using pytest's default shared temp root ran all cases without reported test failures but exited 1 during pytest's final cleanup with `PermissionError: [WinError 5]` at `pytest-current`; using a fresh isolated base temp removed that infrastructure error.
- `npm test` from `integrations/agents-runtime`: **PASS**, Node test runner reported 1,005 tests, 976 passed, 29 skipped, 0 failed; exit 0; duration 496.23 s. Some native process-tree and Windows isolation cases were skipped because the Windows Job Object addon is unavailable; those paths remain unverified on this host.
- `npm run check:agents-runtime-bundle`: **PASS**, bundled runtime smoke reports 39 MCP tools and `mission_start` discoverable; verifier fails closed; no mission dispatched; 25 third-party notices included; exit 0.
- `git diff --check`: **PASS**, exit 0. Git emitted existing LF/CRLF normalization warnings for unrelated changed files.
- No external provider, OAuth flow, CLI, or paid request was used. The only completion upstream in this test is the local fixture on `127.0.0.1`; its API key is synthetic and the profile removal is asserted.

## Independent review and limits

- Independent review first found missing proof of upstream receipt and swallowed/late cleanup. The test was updated to assert the upstream request, verify profile removal, and place server initialization under the `try/finally`.
- The reviewer rechecked the live source and corrected the remaining cleanup concern: `try` starts before `listen()` and `once(..., 'listening')`; no leak was demonstrated. A narrow bind-error interleaving remains unverified, not a reproduced defect.
- This verifies main-process `completeChat` → local proxy → Python sidecar → deterministic local endpoint. It does not verify the rendered settings UI, OAuth authorization/refresh, external provider inference, packaged installer behavior beyond the existing sidecar executable test, or every AI Bridge feature.
- The canonical matrix remains **0/131 verified**. G00 atomic reconciliation is still open, so this evidence promotes no matrix ID.

## Checkout

- Repository: Parallax destination worktree.
- Branch: `codex/v41-parallax-integration`.
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Source/test/evidence changes are uncommitted. No commit, push, CI, publication, or deployment occurred.
- Tests used the existing shared `node_modules` junction; a clean lockfile install remains `NOT_VERIFIED`.
