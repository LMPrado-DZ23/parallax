# G01 — Public patch validation owner approval route

## Scope

Added the public MCP `patch_validate_approve` request path through the Parallax stdio server and authenticated loopback desktop bridge. The main process requires the owner-facing Electron confirmation, uses the selected workspace only, and obtains the executor identity from the separate sandbox execution grant before issuing a one-use approval through the approval grant.

No patch validation command was executed. This evidence covers approval request routing and validation only.

## Evidence

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
- Branch: `codex/v41-parallax-integration`
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` (local modifications are uncommitted)
- `npm run typecheck` — PASS, exit 0 (`tsc` renderer/node/MCP projects)
- `npm exec vitest -- run src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/agent-runtime-host.test.ts src/main/agent-runtime-environment.test.ts` — PASS, 5 files / 66 tests, exit 0
- `npm run lint -- <nine touched TypeScript files>` — PASS after replacing the intentional control-character regex with the existing `sanitizeExternal` helper; an earlier run emitted one lint warning before that correction.
- `git diff --check` — PASS, exit 0; Git reports existing CRLF-to-LF normalization warnings in other dirty files.

## Implemented controls

- Only `/v1/runtime/inspect` accepts the larger 1,100,000-byte body cap needed for the source runtime's 1,000,000-character patch input; other bridge requests retain 64 KiB.
- Unknown argument keys, unsafe command strings, over-limit patches, and out-of-range timeouts are rejected before dispatch.
- The desktop process checks that the exact command is allowlisted and the timeout does not exceed the configured sandbox timeout before showing consent.
- Native confirmation shows the selected project/workspace, command, timeout, patch SHA-256, and a sanitized 6,000-character diff preview. The approval runtime binds the complete patch and workspace snapshot; the dialog can show only a preview for large patches.
- Approval and execution use distinct grants and principal identities. The token is returned only after owner consent and is not logged by this path.

## Not verified / remaining

- NOT_VERIFIED: actual Electron dialog interaction in a running desktop app.
- NOT_VERIFIED: sandbox command execution in Docker or process mode; no sandbox command was run.
- NOT_VERIFIED: end-to-end owner denial/approval and subsequent token consumption by `patch_validate`.
- PARTIAL: long-running `patch_validate` jobs now have in-memory status/cancel tools and bounded output projection. Process-mode cancellation is propagated to the process-tree terminator; Docker-mode cancellation requests cleanup of both producer and consumer. Cancellation is reported as confirmed only after termination/cleanup is confirmed. Job state is lost on application restart.
- PARTIAL: cancellation reaches Git subprocesses used for repository inspection, staging, clone, checkout and patch application. Cancellation is confirmed only when process-tree termination is confirmed. If Git or Docker cleanup is unconfirmed, the job reports the uncertainty and the temporary directory is retained to avoid deleting files still in use.
- NOT_VERIFIED: real Docker cancellation and cleanup, Electron dialog interaction in a running desktop app, and cancellation through a live MCP client.
- NOT_VERIFIED: full project parity or release readiness.

The V4.1 matrix was not promoted by this slice. Its 132 rows remain `NOT_VERIFIED` pending requirement-level review and evidence.

## Cancellation recheck

- `integrations/agents-runtime` `node --test test/sandbox-process-cancel.test.js test/sandbox-process.test.js test/sandbox-approval-u09.test.js test/sandbox-approval-cross-process.test.js` — PASS, 8 passed / 5 skipped / 0 failed, exit 0. The skipped cases require the unavailable Windows Job Object addon or are explicitly platform-skipped.
- `integrations/agents-runtime` `node --test test/workspace.test.js test/sandbox-process-cancel.test.js test/sandbox-process.test.js test/sandbox-approval-u09.test.js test/sandbox-approval-cross-process.test.js` — PASS, 18 passed / 5 skipped / 0 failed, exit 0. Added coverage for confirmed and unconfirmed Git process-tree termination.
- `node --check src/sandbox.js; node --check src/sandbox-process.js; node --check src/sandbox-approval.js` — PASS, exit 0.
- Root `npm run typecheck` — PASS, exit 0.
- Root `npm run lint -- ...` — PASS, exit 0, no warnings after correcting unsafe optional chaining in the patch-job test projection.
- Root `npm exec vitest -- run src/main/dz23-patch-validation-jobs.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts` — PASS, 4 files / 52 tests, exit 0.
- Root `npm exec vitest -- run src/main/dz23-patch-validation-jobs.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.test.ts src/mcp/server.test.ts` — PASS, 4 files / 53 tests, exit 0, including cancel-wait timeout and no-overlap behavior.
- `npm run build` — PASS, exit 0 (typecheck + Vite production build + Electron bundle).
- Two independent read-only reviews found no blocking security/correctness defect in the reviewed paths after rechecks. Findings were addressed locally: cancel timeout reports `cancel_unconfirmed` while the active runner blocks overlaps; result objects are reduced to a bounded allowlist; process termination failures propagate through `safeRepository`, staging and Docker cleanup, preserving temp state. One reviewer confirmed no remaining temp deletion path after unconfirmed Git/Docker termination.
- `git diff --check` — PASS, exit 0, with existing line-ending normalization warnings across unrelated dirty files.
- NOT_VERIFIED: real Docker daemon/container lifecycle, native Electron dialog, and Windows Job Object runtime behavior.
- NOT_VERIFIED: real process-tree termination on Windows with the native Job Object addon and real Docker cleanup under a live daemon.
