# CLI review with selected workspace evidence — 2026-12-23

## Change

The desktop CLI review flow now accepts up to five explicit paths relative to the currently authorized project. It reads only regular UTF-8 files through the existing `workspace_read` tool, whose workspace implementation blocks protected paths and masks recognized secrets. Each file is limited to 8,000 characters and selected evidence to 16,000 characters total; the assembled prompt remains limited to 32,000 characters.

Before dispatch, the desktop confirmation shows the selected paths, character counts, per-file SHA-256 values, and full prompt SHA-256. After confirmation, the host rereads the selected files and fails closed if a path or content hash changed. Only the selected text is appended to the prompt, marked as untrusted evidence. The CLI executor remains reviewer-only, runs in its existing temporary directory, and receives no workspace path or write tools. A direct MCP call carrying `evidence_paths` is rejected unless it has passed through desktop consent.

## Local verification

- `npm test -- --run src/main/cli-review-consent.test.ts` — PASS, 7/7.
- `node --test test/mission-acp-dispatch.test.js` in `integrations/agents-runtime` — PASS, 16/16.
- `npm run typecheck` — PASS.
- `npm run lint` — PASS.
- `npm run build:web` — PASS.
- `npm run check:agents-runtime-bundle` — PASS; bundled runtime reported 39 tools and no mission dispatch.
- Root desktop suite `npm test` — PASS, 663 passed, 1 skipped.
- Full `npm run test:gate` in `integrations/agents-runtime` — FAIL, 1,095 passed, 30 skipped, 1 failed; aggregate line coverage 89.86% against the 90% threshold. The sole failing case, `test/installation.test.js:75`, timed out while starting the installed stdio MCP child (`ETIMEDOUT`).
- Isolated reproduction `node --test test/installation.test.js` — PASS, 4/4. The MCP stdio startup case passed in 8.56 seconds in isolation.
- During the full runtime gate, `test/dashboard-sandbox-420.test.js` verified timeout cleanup: the patch validation test passed in 259.45 seconds, and a follow-up `docker ps` found no containers with the test's `dz23-sandbox-e8d12c42` prefix.

The isolated pass supports an environment-load explanation for the timeout but does not prove the full-suite gate green. Coverage remains below the local threshold and must not be reported as passed. No provider model calls or paid CLI turns were made.

## Scope and state

This evidence covers only the selected-evidence CLI review slice. It does not establish completion of the V4.1 migration or change the project progress denominator. Independent agent review was unavailable because the session's agent thread limit was reached; no independent approval is claimed.
