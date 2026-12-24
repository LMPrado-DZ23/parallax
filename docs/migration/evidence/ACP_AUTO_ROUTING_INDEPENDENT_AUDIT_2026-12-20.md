# ACP auto-routing audit — 2026-12-20

## Status

PARTIAL — independent static review received; the reviewer did not run tests or contact providers. No implementation or approval of ACP automatic routing is implied by this report.

## Scope and evidence

The reviewer traced the current request through the renderer, preload, main process, mission runtime session, and ACP runtime composition in the existing working tree:

- `src/renderer/src/components/Dz23Missions.tsx`: the form sends explicit `executor_profile_id` and `reviewer_profile_id` values.
- `src/shared/bridge.ts`: both profile IDs are required by the request type.
- `src/main/dz23-acp-mission-request.ts`: validates two distinct opaque IDs and creates a closed executor/reviewer DAG.
- `src/main/index.ts`: resolves those profile IDs, obtains native owner consent, persists the mission binding, and passes a fixed `taskProfiles` map to the runtime.
- `integrations/agents-runtime/src/acp-runtime-composition.js`: validates that the approved map covers the full ACP DAG and separates executor and reviewer profile IDs.
- `integrations/agents-runtime/src/mission-dag.js` and `integrations/agents-runtime/src/delegate.js`: inference tasks can use complexity-aware routing and independent target exclusions. That path does not select ACP profiles.
- `src/main/dz23-acp-profile-routing.ts`: a pure selector exists, but is not called by the mission-start path.

The evidence is a source inspection of this working tree. It does not prove live CLI execution, provider identity, account billing, or runtime integration. The reviewer reports no test execution or network/provider calls.

## Findings

1. ACP selection is currently manual and fixed per mission. It does not automatically match CLI profiles to task complexity.
2. Different opaque profile IDs do not prove distinct provider or model identities. Current UI text accurately says this is not verified.
3. ACP profile routing metadata can contain operator-declared provider/model and cost information. That is not evidence of actual upstream identity or subscription/OAuth charges.
4. The ACP runtime deliberately has no inference API/OAuth credentials and is offline/restricted. Its execution costs cannot be claimed as bounded from the existing inference budget.
5. Mission recovery persists selected profile bindings. An automatic route must persist its resolved choice and reuse it on recovery; re-selection could silently change the executor or auditor.
6. Both desktop IPC and MCP mission starts pass through native owner consent. Any automatic route must show the resolved target and limitations before execution and must not let renderer/MCP input expand permissions.
7. ACP failures do not silently fall back to text inference. Preserve that fail-closed behavior.

## Routing boundary

- **Inference API/OAuth:** keep using the existing complexity, target eligibility, explicit price, budget, and independent-review routing controls where their configured evidence is valid.
- **CLI/ACP execution:** do not label routing cost-aware or model-independent until the selected profile's actual identity and applicable billing boundary can be verified. An unknown identity or unbounded external charge must exclude that profile from automatic selection when the respective policy is required.
- **Local execution:** the RTK command-line utility is a developer-side token/context optimization. Its local use does not demonstrate reduced provider cost or change task permissions; do not represent it as a model router.

## Acceptance conditions before ACP auto-routing

- Route only against the verified, owner-authorized profile catalog and closed capability declarations.
- Define and validate task complexity using recorded, reviewable signals; do not map one fixed `code`/`review` label to an unsubstantiated model tier.
- Resolve the full executor and auditor selection in the trusted main process, before consent.
- Require verifiable provider/model identity for auditor independence. Different profile IDs alone are insufficient.
- Enforce a real, applicable cost ceiling or clearly require explicit owner consent where the provider's subscription/OAuth billing cannot be bounded. Never claim the inference API budget covers CLI calls.
- Persist the resolved profiles, identity evidence, policy/catalog version, cost evidence, and route reason with the mission binding. Reuse that exact decision on recovery or fail closed if it is revoked.
- Keep the auditor read-only, hide executor rationale and mutable mission memory, and preserve exact-target exclusion for inference auditors.
- Test UI and MCP paths, no-eligible-target, duplicate identity, unknown cost, over-budget, revocation, restart/recovery, cancellation, and regression before claiming local verification.

## Decision

Do not connect the pure ACP selector to mission start yet. The current available inputs cannot establish actual model identity and ACP CLI billing, so a connection would create misleading cost/independence guarantees. Continue local implementation in independent areas and treat these criteria as a release-blocking gap for automatic ACP routing. API/OAuth complexity-aware routing remains a distinct path and must not be conflated with CLI workspace execution.

No tests were run for this document. No provider call, purchase, push, commit, or deployment occurred.

## Related local regression check

After receiving the independent audit, the existing inference-complexity and ACP-dispatch regression suites were run locally:

- `node --test test/routing-complexity.test.js test/inference-routing-delegate.test.js test/mission-acp-dispatch.test.js` in `integrations/agents-runtime`: **PASS**, 25 passed, 0 failed, 0 skipped; exit code 0.
- This verifies existing local policy/dispatch behavior only. It does not add automatic ACP routing or prove a real CLI/provider integration.
- `git diff --check -- docs/migration/evidence/ACP_AUTO_ROUTING_INDEPENDENT_AUDIT_2026-12-20.md`: **PASS**, exit code 0.
