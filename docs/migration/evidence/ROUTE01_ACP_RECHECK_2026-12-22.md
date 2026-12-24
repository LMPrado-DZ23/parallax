# ROUTE-01 — ACP route recheck

Date: 2026-12-22  
Worktree: `work/parallax-unification`  
Branch: `codex/v41-parallax-integration`  
SHA: `8d431417d46bc350cce8addaf9552b6593a90d49`

## Verified locally

- The adaptive ACP route sorts candidate profiles by stable profile ID before selecting executor, optional fallback, and reviewer: `src/main/dz23-acp-adaptive-route.ts`.
- Route selection rechecks the candidates and full route after user consent and before creating a mission binding in `src/main/index.ts`; the persisted binding includes a SHA-256 route decision.
- The mission cost ceiling is enforced in the route selector as USD 0.10 across executor, optional fallback, and reviewer. Cost source/evidence are profile declarations with an expiry; they are not independent provider billing telemetry.
- `createAcpDagExecutor` makes one alternate prelaunch attempt only for an allowlisted failure with `effects: 'none'`, on task attempt 1, with a distinct fallback ID and valid route-decision hash. Once a process has launched or the outcome is uncertain, it does not fallback; uncertain outcomes map to `provider_effect_unknown`.
- ACP executes in isolated processes with brokered read-only or staged filesystem access; this check does not independently prove OS isolation in a packaged runtime.
- Route and executor tests: `npx vitest run src/main/dz23-acp-adaptive-route.test.ts` — PASS, 8 tests; `node --test integrations/agents-runtime/test/acp-mission-executor.test.js` — PASS, 27 tests; combined shell command exit code 0.

## NOT_VERIFIED / incomplete

- Reviewer diversity is explicitly `declared_distinct_only`. Vendor/model identity comes from operator declarations; no evidence here proves which model the executable actually loaded. A distinct profile ID alone is not independent-model proof.
- Cost is operator/profile-declared; no live price or bill was queried. This block made no provider calls.
- The selector reserves an optional fallback based on a declared higher maximum complexity ceiling even for ordinary tasks. The runtime currently uses it for allowlisted no-effect prelaunch failures. Whether this meets ROUTE-01's narrower escalation triggers needs a final contract decision and an end-to-end test; the route alone does not prove task-quality escalation after a rejected criterion/test.
- Tests use local fixtures. They do not homologate a real ACP model/provider or verify actual reviewer identity.

## Result

This verifies bounded local routing and no-fallback behavior after launch/uncertain effects for the tested adapter. It does not complete ROUTE-01 or change the formal matrix count. Keep the row NOT_VERIFIED until identity, cost, trigger semantics, and real per-profile evidence satisfy the full criterion.
