# Agent routing by complexity and role — proposal — 2026-12-20

## Status

Proposal only. No routing behavior or provider-call behavior was changed in this block. This document does not promote any V4.1 matrix ID; G00 remains unreconciled.

## Verified baseline

- `integrations/agents-runtime/src/routing-stats.js`: adaptive history ranks targets by observed success, latency and rate-limit state, but only within the same effective cost tier.
- `integrations/agents-runtime/src/delegate.js`: task type is inferred from role; configured escalation is an exact target checked against operator-declared capability ranks. Escalation can happen for configured task types or after defined failure/invalid-output paths.
- `integrations/agents-runtime/src/targets.js`: eligibility already applies provider tier and paid-use policy before routing.
- `integrations/agents-runtime/src/tools.js`: `routing_explain`, `cost_estimate`, consensus and swarm tools already provide explainability, bounded estimates and independent reviewer selection. Reviewer diversity can be unavailable and is reported.
- `integrations/agents-runtime/src/config.js`: cost, token, call and deadline limits exist; prices are configuration supplied.
- `integrations/agents-runtime/test/routing.test.js` and `router.test.js`: fixtures verify routing order, diversity, provider failure and configured escalation. They do not establish live provider quality.
- `integrations/agents-runtime/src/cli-providers.js` and ACP mission-executor modules form CLI execution paths distinct from the inference provider router. No evidence in this block establishes a single cross-CLI/API model scheduler.

## Recommended policy

1. Keep inference and agent execution as separate capability adapters. A provider/API target produces a model response; a CLI target runs an authorized agent process. The scheduler may compare eligible capabilities, but credentials, workspace authority, process controls and audit context remain separate.
2. Build a task envelope from explicit fields first: role, task type, requested tools, data policy, workspace permission, risk, output contract, deadline and hard token/cost ceilings. Derive an explainable complexity band from deterministic signals such as security/data impact, number of dependent steps, uncertainty, test failures, patch scope and prior failed attempts. Do not ask an LLM to self-certify its own route or permissions.
3. Filter candidates before scoring: supported protocol/role/tools, authentication, data-location policy, workspace permissions, health, quota and cost ceiling. Then choose the least-cost eligible candidate that meets the declared capability floor. Use observed task-specific quality and latency only as evidence within compatible candidates; cold-start observations must remain neutral.
4. Escalate one bounded level when an observable trigger occurs: invalid structured output after repair, provider execution failure before side effect, test/acceptance failure, unresolved reviewer finding, or a declared high-risk task. Record trigger, candidate capabilities, policy version, budget remaining and outcome. Never retry when provider effect is unknown; route to reconciliation instead.
5. Keep executor and auditor separate. Auditor receives requirements, baseline and resulting diff/evidence, has read-only workspace authority, excludes executor rationale/answer from its initial context, and uses a different provider/model identity where available. Report when diversity cannot be achieved; do not call same-model repetition independent review.
6. Apply hard ceilings to the whole mission across retries, reviewers and synthesis: cost, tokens, calls, deadline, recursion and output. Missing price data must not be described as a precise monetary estimate. Any paid route remains subject to explicit operator policy.
7. Expose a dry-run route explanation with complexity signals, exclusions, chosen candidate, estimated budget source, escalation condition and reviewer diversity. Persist a versioned decision record without prompts, credentials or sensitive data.

## Token and cost control

- Continue using RTK as an optional local developer command-output reducer where its output preserves exit codes and failure evidence. The verified environment has RTK 1.3.0; `rtk test npm test` completed with exit 0 in the native-enabled runtime suite, and the compressed summary reported 0 failures, 0 cancellations and 14 skipped tests. It did not show the total passed count.
- RTK command-output compression reduces text sent into the coding assistant's context; it does not by itself prove fewer tokens billed by inference providers inside Parallax. Do not claim provider cost savings without before/after measurements.
- Do not bundle RTK into Parallax until the exact component/license and redistribution terms are reviewed. Prefer opt-in external tooling for local development first; keep raw-output fallback for diagnosing failures.
- For application inference, reduce cost through candidate eligibility, least-cost capability matching, bounded context, input/output limits, usage-aware budgets, caching only where privacy and correctness permit, and escalation only on recorded triggers. Measure quality regression against a versioned task set before enabling automatic policies by default.

## Implementation sequence and acceptance

1. Finish G00 source/branch/function reconciliation and map the routing-related V4.1 requirements; preserve all existing IDs.
2. Add a versioned policy interface and dry-run classifier output without changing dispatch. Unit-test every signal, threshold, missing-data case and deterministic tie-break.
3. Add route-choice tests proving unsafe, unsupported, over-budget and unauthenticated candidates are excluded before quality/cost ranking.
4. Integrate API and CLI capability adapters behind the same task envelope while keeping their auth and execution controls separate. Test each with local deterministic fixtures; then prove real installed integrations individually without paid calls.
5. Add escalation and reviewer tests for success, timeout, invalid output, test failure, unknown side effect, exhausted budget and unavailable diversity.
6. Enable automatic route selection only after shadow-mode decisions match policy and a versioned regression set passes. Preserve an operator override and rollback to existing routing configuration.

Acceptance requires an explainable choice, least-cost eligible assignment, no policy bypass, bounded escalation, reviewer independence evidence, no extra dispatch when effects are unknown, and regression evidence for existing API/CLI flows. No success rate or savings target is asserted until measured.

## Full runtime suite evidence in this block

- Command: `rtk test npm test` from `integrations/agents-runtime`, with the locally built Windows N-API addon path supplied and `DZ23_WORKSPACE_BACKEND` unset.
- Result: process exit 0; RTK summary: `fail 0`, `cancelled 0`, `skipped 14`, duration `447975.9315 ms`.
- Limitation: RTK's compressed final-five-lines output omitted the total passed count, so this record does not claim a passed-test total.
- No provider/model was called. No commit, push, CI run, package publication or deployment occurred.
- HEAD remained `8d431417d46bc350cce8addaf9552b6593a90d49`; working tree already contained extensive changes before this block.
