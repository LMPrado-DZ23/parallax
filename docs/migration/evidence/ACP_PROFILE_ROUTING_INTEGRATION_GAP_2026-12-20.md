# ACP profile routing integration gap — 2026-12-20

## Status

PARTIAL — independent source review completed; automatic ACP profile routing remains unimplemented and NOT_VERIFIED. This record does not promote a V4.1 matrix requirement.

## Checkout reviewed

- Repository: Parallax worktree `work/parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Reviewer: separate read-only subagent; no files edited, providers or network used, or CLI agent invoked. Reviewer did not run tests.

## Findings reproduced by source inspection

1. `src/main/dz23-acp-profile-routing.ts` exports a pure `routeAcpProfile()` selector, but current source has no caller outside its tests. `src/main/index.ts` validates explicit executor/reviewer profile IDs, resolves them, obtains owner consent and persists those IDs in the mission binding. The MCP bridge also requires explicit IDs.
2. Runtime composition requires different profile IDs for executor and reviewer and gives the reviewer read-only capabilities. This proves role/process-profile separation in the binding, not distinct authenticated upstream models or accounts.
3. Selector inputs include candidate identity, authentication, availability, and cost declarations. The selector validates their shape and consistency but does not authenticate the source or measure runtime identity/billing. The profile catalog's image/executable verification does not establish model identity or provider billing.
4. ACP mission start does not derive the selector's 1–4 complexity level from the mission, route candidates by that level, or persist a route decision for recovery. Existing inference routing is a separate API/OAuth path.
5. The current selector test suite proves pure-policy behavior on synthetic candidate data. It does not prove automatic mission routing, actual ACP identity/authentication, real CLI billing, or live CLI execution.

6. An independent read-only reviewer reproduced the dispatch gap and also confirmed that MCP mission start requires explicit `executor_profile_id` and `reviewer_profile_id` (`src/mcp/server.ts`, around the `mission_start` schema), so the current remote tool contract has no automatic-routing request mode.
7. The ACP session supports capability-gated `session/options`, and `session/new` can advertise model configuration choices; `setModel()` only accepts an advertised value and verifies the agent's returned configuration. The mission executor does not call either model discovery or model selection before prompting. A confirmation from the ACP agent would prove its reported configuration only, not provider identity or billing.
8. Existing adaptive inference routing is a different path: `integrations/agents-runtime/src/delegate.js` invokes `classifyComplexity()` and `selectLeastCostCandidate()` for configured inference targets. It does not dispatch an authorized workspace-writing agent task and therefore cannot substitute for ACP executor/auditor routing.

## Decision

Do not connect the selector to mission dispatch using renderer supplied or operator-declared facts as if they were runtime verified. Preserve explicit owner consent and the current warning that model/provider independence is unverified. Automatic ACP routing must remain unavailable until the trusted main process can build candidates with provenance, present the resolved route and evidence at consent, persist an immutable route binding and reuse it on recovery, and fail closed on revocation or insufficient evidence.

The independent reviewer agrees with this constraint. Its additional proposed vertical slice is to resolve executor and auditor candidates before owner consent, persist the exact route decision, and then apply only an ACP model value that the selected agent advertises. The current runtime does not yet implement that slice.

When provider/model identity or CLI billing cannot be verified, represent the corresponding claim as declared or unknown. Do not report a verified independent model audit or a bounded actual charge based on profile IDs, executable hashes, or a self-entered price alone.

## Reproduction commands (source inspection only)

```powershell
rg -n "routeAcpProfile" src/main integrations/agents-runtime/src integrations/agents-runtime/test
rg -n "validateDz23AcpMissionStartRequest|executor_profile_id|reviewer_profile_id" src/main
rg -n "resolveRuntimeId|taskProfiles|reviewers|executors" integrations/agents-runtime/src/acp-runtime-composition.js
rg -n "costEvidence|costSource|authenticationStatus|declared_distinct_only|sameIdentity" src/main/dz23-acp-profile-routing.ts src/main/dz23-acp-profile-routing.test.ts
```

These commands were used for source inspection in the read-only review. No tests were executed by that reviewer. Existing policy unit tests are not end-to-end evidence for automatic ACP routing.

## Next implementation gate

- Build ACP routing candidates only in the trusted main process from the verified profile catalog and separately sourced routing metadata.
- Derive and version task complexity from bounded, reviewable task signals; preserve the unknown state where the signals do not support a level.
- Resolve executor and auditor before native consent; show selected targets, complexity evidence, cost provenance and independence limits.
- Persist the decision, policy/catalog version, provenance and bindings atomically; recover with the exact same decision or fail closed.
- Test altered metadata, same declared identity under separate profile IDs, unknown/expired cost, revocation, availability change, consent cancel, restart/recovery, cancellation, and no eligible route without external provider calls.

## Independent review receipt

- Reviewer: separate subagent `Peirce the 3rd`; read-only, no edits, no tests, and no provider/network calls.
- Scope: route selector, mission start, MCP request schema, ACP options negotiation, runtime composition, and existing inference route.
- Result: no evidence that ACP auto-routing currently reaches dispatch; findings above independently corroborated the source-level gap.
- Limit: static review is not a runtime integration test and does not establish actual CLI model or billing identity.

## Related inference-routing improvement in this block

To improve the already-connected inference route while preserving the ACP gap above, `missionTaskComplexitySignals()` now derives bounded complexity inputs from the DAG task title, mission goal, prompt, attempt count, and dependencies. It recognizes a limited English/Portuguese vocabulary, and sends those signals to the existing adaptive inference selector. Unknown/truncated task text becomes an unknown risk dimension and is routed at the highest complexity band; the signal does not grant execution permissions. This does **not** connect the ACP profile selector to mission dispatch and does not prove the accuracy of lexical risk classification.

- `EVIDENCE: node --test --test-concurrency=4 test/mission-complexity-signals.test.js test/inference-routing-delegate.test.js test/routing-complexity.test.js | 23 passed, 0 failed, 0 skipped, exit 0 | integrations/agents-runtime`
- `EVIDENCE: npm run check:agents-runtime-bundle | PASS, exit 0; bundled runtime smoke reported 39 MCP tools, mission_start discoverable, verifier fail-closed, and no mission dispatched | Parallax root`
- `EVIDENCE: npm run typecheck | PASS, exit 0 | Parallax root`
- `EVIDENCE: npm run lint | PASS, exit 0 | Parallax root; this script covers src and scripts, not integrations/agents-runtime`
- `EVIDENCE: git diff --check | PASS, exit 0; Git emitted existing CRLF-to-LF warnings for unrelated dirty files | Parallax root`
- Cases cover English and Portuguese risk vocabulary, mission-level context, bounded/truncated prompt handling, unknown-risk escalation, adaptive target eligibility, reviewer target exclusion, and fail-closed routing.
- Independent follow-up review by the same read-only reviewer confirmed bounded text construction (at most 40,000 characters) and no permission change in the inspected call path; it found no confirmed bug in truncation handling. Level 4 may leave a task without a compatible route or increase cost. Remaining limits: negation/context and unlisted vocabulary are not semantically understood; signal counts are estimates, not measured file/tool effects. Large-task performance was not benchmarked.
- No external provider was called. The separate finding that ACP automatic routing is not connected remains open.

No provider calls, spending, commits, push, publication, or deployment occurred.
