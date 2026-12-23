# ROUTE-01 missing risk signal floor — local verification — 2026-12-23

## Scope

This slice addresses one conservative-classification clause in matrix requirement `ROUTE-01`: a missing or invalid complexity signal must prevent level 1 and be recorded as unknown. It does not claim completion of ROUTE-01 or promote a matrix state.

## Change

`integrations/agents-runtime/src/routing-complexity.js` now records `highRiskSignals` as unknown when the field is absent or invalid. Since complexity classification already floors incomplete envelopes at level 2, an envelope with all seven numeric counts but no explicit risk inspection can no longer be classified as level 1. An explicit empty array remains the representation of a completed inspection with no recognized risk signals. Truncated and unrecognized risk inputs retain their existing level-4 behavior.

## Verification

- `node --test integrations/agents-runtime/test/routing-complexity.test.js integrations/agents-runtime/test/mission-complexity-signals.test.js`: PASS, 15 tests.
- `npm run check --prefix integrations/agents-runtime`: PASS, syntax checks and 0 lint problems.
- `npm run test:gate --prefix integrations/agents-runtime`: FAIL at the repository-wide line-coverage threshold (89.88% vs 90%). Test summary: 1,099 passed, 0 failed, 30 skipped; no behavioral assertion failed. The threshold miss is recorded as a failed gate and is not waived.
- `node --test --experimental-test-coverage --test-coverage-include=src/routing-complexity.js test/routing-complexity.test.js test/mission-complexity-signals.test.js`: PASS, 15 tests; focused source coverage 93.33% lines, 91.30% branches, 90.91% functions.
- GitHub Actions run `51239103652` on commit `87c703dc4364db8778e5d77b7ded801d10e8f307`: completed SUCCESS; Desktop application, Provider bridge, Agents runtime, and Agents runtime (Windows Job Object) jobs all completed successfully, including both full runtime test gates.

## Limits

- This is local unit/runtime evidence only; it does not prove real provider cost, authentication, availability, dispatch behavior, or CLI/ACP routing.
- The broader independent ROUTE-01 audit remains `PARTIAL`: atomic escalation, effect reconciliation, and real dispatch/client proof are still outstanding.
- The one local aggregate coverage shortfall did not reproduce in either full CI runtime gate on the pushed commit.
- The canonical V4.1 matrix currently has 132 unique IDs, all `NOT_VERIFIED`, with empty `ID atômico vinculado` fields; G00 reconciliation is still pending. No project percentage is inferred from this slice.
