# G01 partial evidence — patch validation timeout compatibility

Destination branch: `codex/v41-parallax-integration`  
Destination HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49` (local changes uncommitted)  
DZ23 source snapshot: `57233db61b4317b9678e217c326d8f7db9fbdb5f`  
State: `PARTIAL`; G01 and overall V4.1 matrix remain `NOT_VERIFIED`.

## Contract finding

At the source snapshot, `patch_validate` required `workspace`, `patch`, and `command`; `timeout_ms` was optional (`source-dz23-current/src/tools.js`, tool schema near line 330). The integrated runtime had made `timeout_ms` required in both `patch_validate_approve` and `patch_validate`, in addition to the new required `approval_token` on execution.

The distinct-actor approval is a security requirement and remains required. Restoring an implicit unauthenticated sandbox execution would remove the approval control, so this change restores only the optional timeout behavior.

## Change

- Both integrated tool schemas accept omitted `timeout_ms` and publish the configured default of 300,000 ms.
- Both approval and execution handlers normalize omitted timeouts using `sandboxTimeoutMs` (or the same 300,000 ms fallback) and clamp explicit values to the configured ceiling before constructing the exact approval binding.
- `approval_token` remains required for `patch_validate`; approver and executor must remain distinct and the token remains one-use and bound to workspace, patch, command, timeout and workspace snapshot.

## Verification

- `node --test --test-reporter=spec integrations/agents-runtime/test/sandbox-approval-u09.test.js`: PASS, 3 passed, 0 failed, 3 skipped. Three cases requiring the Windows Job Object addon were skipped because it is unavailable in this local environment. The added no-timeout case verifies that the published schema omits timeout from `required`, advertises the 300,000 ms default, and that approval/execution proceed to the sandbox boundary with the same defaulted binding; on this host the sandbox boundary then fails closed because the native addon is missing.
- `node --test --test-reporter=spec integrations/agents-runtime/test/schema.test.js integrations/agents-runtime/test/mcp.test.js`: PASS, 18/18.
- `npm run build:agents-runtime`: PASS, exit 0; the integrated runtime bundle was produced.
- `git diff --check`: no whitespace errors; existing CRLF/LF notices remain in other changed files.
- No provider calls, commit, or push.

## Remaining limits

The new approval workflow is proven by runtime tests but has no confirmed Parallax UI/IPC journey for choosing an approver and executing as a distinct actor. Real Windows sandbox execution is not verified in this environment. G01 still requires full MCP/client/CLI contract and behavior coverage, so no matrix row is marked complete.
