# ROUTE-01 — durable ACP route-attempt ledger

Date: 2026-12-23
Branch: `codex/v41-parallax-integration`
Base SHA: `8a0cbbeb99f9deb1dee140582693600b277eb76c`

## Change

ACP executor attempts now send bounded route transition evidence to the DAG checkpoint callback when a valid main-process route decision SHA-256 exists. Events identify only stage (`primary` or `fallback`), transition state, attempt/profile IDs, route decision hash, effect outcome and bounded error code; prompts, credentials and provider output are excluded.

The mission DAG validates event shape and transition order, persists each transition with the task checkpoint, binds the latest event chain to `route_attempt_binding_id`, and validates the chain and binding during recovery. A failed durable checkpoint aborts before a later ACP dispatch. A route whose effect is uncertain is checkpointed as unknown and remains uncertain after recovery; it cannot trigger automatic fallback. Existing single-profile or unbound ACP tasks without a route hash do not emit route events. Existing ACP escalation evidence and DAG attempt accounting remain in place.

## Acceptance evidence

- `node --test test/acp-mission-executor.test.js test/mission-manager-acp-executor.test.js` — PASS, 42/42, exit code 0 after the final recovery-binding change.
- `npm run check` — PASS, syntax checked 283 JavaScript files, 0 lint problems, exit code 0.
- `git diff --check` — PASS; only line-ending normalization warnings were reported for existing CRLF files.
- Independent review found one P2 (route-chain/task-attempt binding on recovery); the implementation added and persisted `route_attempt_binding_id`, and the reviewer confirmed that finding corrected. Reviewer did not execute tests.
- Prior CI run 41 (`51249289847`) completed SUCCESS on base SHA `8a0cbbeb99f9deb1dee140582693600b277eb76c`; it does not include this worktree diff.

## Limits

This verifies a local ACP route-attempt ledger slice only. It does not complete ROUTE-01, prove model identity or live provider dispatch, prove real-provider cost, or change the V4.1 matrix status. CI for the new commit must pass before claiming remote verification.
