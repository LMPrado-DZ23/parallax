# ACP reviewer dependency gate and regression — 2026-12-22

- Branch: `codex/v41-parallax-integration`
- Commit: `ca3fe71e5f5f8a4d61f8b1ec48ffb508bf5f5fbb`
- Scope: enforce that every read-only ACP reviewer depends on all ACP executor nodes in the normalized mission DAG.

## Finding and correction

A read-only review found that runtime composition required distinct executor/reviewer profile IDs but did not require a reviewer to depend on executor nodes. Since reviewer context collects staged changes from its direct dependencies, a malformed DAG could reach completion without the reviewer seeing the executor proposals.

The runtime composition now rejects that plan with `acp_reviewer_evidence_required`, before opening a workspace or starting an ACP process. The regression fixture includes two distinct executor profiles and a reviewer that depends on only one; it verifies rejection and zero process/workspace setup. A follow-up independent read-only audit confirmed the finding closed at the composition boundary and found no bypass through the normalized DAG path inspected. The review notes that full desktop-to-runtime execution and multiple-reviewer end-to-end behavior remain unverified.

## Verification

- `node --test --test-concurrency=1 test/acp-runtime-composition.test.js test/mission-acp-dispatch.test.js` — PASS, 16/16, exit 0.
- `npm run check` — PASS, 271 JavaScript files syntax-checked, lint 0, exit 0.
- `npm run check:release` — PASS, version 4.4.1, 411 public files, no matched secret patterns, exit 0.
- `npm run check:public` — PASS, 412 tracked and 411 listed, exit 0.
- `git diff --check` — exit 0.

## Full-suite observation

`npm test -- --test-concurrency=4` emitted one failure at `test/audit-410-missions.test.js:558`: `cancelling a paused mission persists the terminal state for status after restart` (reported duration about 146.5 s). The broad runner then produced no further output for several minutes and was interrupted. It exited 1 without a final aggregate report. The exact case was rerun using `node --test --test-concurrency=1 --test-name-pattern='cancelling a paused mission persists the terminal state for status after restart' test/audit-410-missions.test.js` and passed 1/1, exit 0, in about 31 s. The cause of the differing outcome is not established; it is not labeled a flake, and full-suite status is INCONCLUSIVE.

## Product and matrix limits

No provider, API, OAuth, or paid CLI call was made. The fix establishes a structural validation rule and focused regression only; real ACP/Docker behavior and UI-to-runtime homologation remain `NOT_VERIFIED`. The raw V4.1 matrix remains 0/132 verified and the official project percentage remains `NOT_VERIFIED` pending G00 atomic denominator reconciliation. No release readiness is claimed.
