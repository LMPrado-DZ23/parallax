# G01 — Inference escalation trigger correction

Date: 2026-12-22  
Worktree: `work/parallax-unification`  
Branch: `codex/v41-parallax-integration`  
Base SHA: `8d431417d46bc350cce8addaf9552b6593a90d49`

## Requirement and finding

ROUTE-01 in the canonical V4.1 matrix permits automatic escalation after specified triggers (repaired structured output still invalid, acceptance/test failure with no effect, or confirmed high risk) and blocks retry/escalation while a provider effect is unknown.

An independent read-only review found that `integrations/agents-runtime/src/delegate.js` inserted the configured escalation target after any provider failure with recorded attempts. `integrations/agents-runtime/test/router.test.js` and `test/capacity-escalation.test.js` demonstrated this behavior for `provider_unavailable` with `failed_before_effect`. The review also confirmed that `provider_effect_unknown` already terminates before failover in `delegate.js` and `provider-call-attempt.js`.

## Local change

Removed generic provider failure as an escalation trigger. Ordinary failover to the next regular candidate remains. Explicit task-type policy can still select its configured high-risk target before dispatch, and `delegateStructured` can still request one escalation after two invalid structured responses with a repair attempt between them. Unknown provider effects remain blocked before any automatic retry or failover.

Tests were updated to assert ordinary failover, no generic escalation, retained high-risk policy selection, and retained structured-output escalation.

## Verification

- `node --test integrations/agents-runtime/test/router.test.js integrations/agents-runtime/test/capacity-escalation.test.js integrations/agents-runtime/test/structured-output-escalation.test.js integrations/agents-runtime/test/inference-routing-delegate.test.js` — PASS, 41 tests, 0 failures, 0 skipped; exit code 0.
- `npm run build:agents-runtime` — PASS; exit code 0. Runtime bundle generated locally at `dist/dz23-runtime/src/index.js`.
- `git diff --check` — PASS, exit code 0. Git printed existing working-tree CRLF/LF advisories for unrelated modified files.
- Independent review before the correction — confirmed the generic escalation defect. Independent review of the final patch — NOT_VERIFIED (review agent unavailable after correction).

## Scope limits

This is evidence for one ROUTE-01 defect correction only. It does not prove the whole ROUTE-01 requirement: ACP behavior, all authentication and cost-source claims, real provider/CLI profiles, reviewer identity, effect reconciliation, and end-to-end homologation remain to be verified. Do not mark ROUTE-01 complete based on this record.
