# G01 partial evidence — account_status schema compatibility

Date: 2026-12-22
Repository: Parallax integration worktree
Branch: `codex/v41-parallax-integration`
HEAD before this uncommitted slice: `8d431417d46bc350cce8addaf9552b6593a90d49`
State: `PARTIAL`; this does not satisfy G01 or any full-product parity requirement.

## Finding

The clean DZ23 source exposes `account_status.accounts[].verified_adapter` in its output schema. The integrated runtime renamed that output to `verified_text_response_adapter`, so older clients reading the former field could lose the value. The integrated runtime now emits both: `verified_adapter` is derived as the boolean alias of `verified_text_response_adapter`. This is an additive compatibility correction.

The helper `accountStatusEntry` is covered by a local behavioral test for true/false values and selected/unselected providers. The test does not launch a CLI, inspect credentials, or call a provider.

## Verification

- `node --test test/account-status-compat.test.js test/schema.test.js` in `integrations/agents-runtime`: PASS, 14/14, exit 0.
- `node --test test/mcp.test.js` in `integrations/agents-runtime`: PASS, 5/5, exit 0.
- The first draft of the new test failed because clearing `PATH` did not disable provider-specific/default CLI discovery. The test was changed to exercise the pure account-output mapping; no claim is made about live CLI discovery here.

## Remaining compatibility gap

`patch_validate` remains a deliberate breaking contract change relative to the clean DZ23 source: `timeout_ms` is newly required and `approval_token` is newly required. The integrated implementation requires a short-lived, one-use approval by a distinct authenticated actor, bound to workspace, patch, command, and timeout. This block does not weaken that security control. Compatibility for existing clients and the complete migration/UX path have not been proven; classify as unresolved for G01.

## Limits

This evidence covers one output-field alias and a focused runtime regression suite. It does not prove the remaining MCP tool schemas, semantic parity, errors, progress, cancellation, real-client interoperability, packaging reachability, UI integration, or full migration safety. The canonical V4.1 matrix remains unchanged (`G01=NOT_VERIFIED`; overall verified count remains 0/132).
