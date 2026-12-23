# Runtime routing: escalation after a confirmed no-effect failure

Date: 2026-12-23
Branch: `codex/v41-parallax-integration`
Base before this change: `5b03bfed5d820f311cbd2ab8d800166f50fa7203`

## Requirement alignment

The GOAL V4.1 policy requires bounded retries and one automatic escalation per level, with cumulative attempt and cost limits (GOAL lines 81–89). Matrix `U08` requires routing to filter for safety and then rank by quality, latency, and cost. This change implements one narrow inference-runtime path; it does not establish universal API/CLI routing or promote a matrix row.

## Change

- In `integrations/agents-runtime/src/delegate.js`, an `auto` inference request may escalate to the configured target only when that target is already an eligible candidate and its operator-declared task capability is strictly higher than the baseline.
- The stronger target is moved immediately after a provider attempt whose trusted adapter outcome is exactly `failed_before_effect`. Ambiguous outcomes stop in the existing `provider_effect_unknown` path; missing and invalid outcome values do not qualify.
- The first primary attempt has no internal retry while this escalation is eligible. The escalation attempt has retries disabled. Existing durable escalation claim, per-dispatch budget admission, and three-dispatch task cap continue to apply.
- A denied budget admission does not produce a provider call. Ordinary eligible failover remains available after the denial.
- The existing event includes `dispatch_stage: claim_admitted_pre_provider_call` to clarify that its audit event precedes provider submission.

## Verification

- `node --check src/delegate.js` — PASS, exit 0.
- `git diff --check` — PASS, exit 0.
- `node --test --test-name-pattern="confirmed no-effect|ambiguous provider|ineligible escalation|budget denial prevents" test/router.test.js test/structured-output-escalation.test.js` — PASS, 5 tests, 0 failed, exit 0.
- `node --test --test-name-pattern="persisted TaskState running task resumes as uncertain without redispatch" test/roadmap-420.test.js` — PASS, 1 test, 0 failed, exit 0. The persisted state includes a consumed escalation claim and one provider-dispatch reservation; resume preserves both, marks the task uncertain, and makes no provider call.
- Coverage includes immediate escalation (`p1 → p3`), ambiguous/missing/invalid effects, an escalation target outside the authorized rotation, a cost-denied stronger target, and the existing three-dispatch structured-output flow.
- Independent read-only review by Dalton found no concrete blocking defect in the diff. The review notes the deliberate tradeoff of skipping an internal retry on the first primary attempt when a stronger eligible route exists.

## Limits and unresolved items

- A restored in-flight TaskState carrying `escalation_claimed: true` and one reserved provider dispatch is covered by `roadmap-420.test.js`: it resumes as `uncertain` and does not redispatch. A hard process kill at every persistence boundary and reconciliation of a consumed claim remain `NOT_VERIFIED`; the conservative checkpoint may consume the one-use opportunity without a call.
- This does not prove route identity for live models, universal CLI/API selection, provider interoperability, or release readiness.
- The full Agents Runtime CI for this code change had not yet run when this evidence was written. The previous green CI (`51373926528`) covers base `5b03bfe`'s parent state, not this change.
- No providers were called and no external provider costs were incurred.
- V4.1 matrix remains **0/132 verified; 132 pending**. No requirement state was changed.
