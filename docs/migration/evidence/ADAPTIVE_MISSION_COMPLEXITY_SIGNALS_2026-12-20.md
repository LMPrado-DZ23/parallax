# Adaptive mission complexity inputs — 2026-12-20

## Change

Mission DAG dispatch now supplies the adaptive inference router with bounded signals computed from the validated normalized node and its current attempt: one delegated step, the node's direct dependency count, and the number of prior DAG attempts. This does not change permissions or model eligibility.

The DAG does not currently prove file counts, tool-call counts, acceptance-constraint counts, or ambiguity. Those dimensions remain absent so `classifyComplexity` treats the measurement as partial and will not classify the work below its conservative standard band. The DAG also supplies no risk labels: a task category such as `security` or `ops` alone does not prove a specific high-risk action. Explicit manual targeting remains unchanged.

## Evidence

- `EVIDENCE: node --test test/roadmap-420.test.js test/inference-routing-delegate.test.js test/routing-complexity.test.js | 56 passed, 0 failed, exit 0 | integrations/agents-runtime | current working tree`
- `EVIDENCE: npm test | 993 passed, 29 skipped, 0 failed (1,022 total), exit 0 | integrations/agents-runtime | current working tree`
- `EVIDENCE: npm run typecheck | PASS, exit 0 | Parallax root | current working tree`
- `EVIDENCE: npm run lint | PASS, exit 0 | Parallax root | current working tree`
- `EVIDENCE: test 'DAG cumulatively caps provider dispatches at three across task retries and restores the counter' | observed priorFailures sequence 0, 1, 2 at the router boundary | integrations/agents-runtime/test/roadmap-420.test.js`
- `EVIDENCE: delegation_route_selected now records score, normalized known signals, unknown dimensions, recognized/unknown risk labels, and risk-list truncation without the prompt | integrations/agents-runtime/src/delegate.js; asserted by integrations/agents-runtime/test/inference-routing-delegate.test.js`
- `EVIDENCE: node --test test/routing-complexity.test.js test/inference-routing-delegate.test.js | 14 passed, 0 failed, exit 0 | integrations/agents-runtime`
- `EVIDENCE: rtk test node --test test/routing-complexity.test.js test/inference-routing-delegate.test.js | exit 0, fail 0, cancelled 0 | integrations/agents-runtime; RTK condensed summary omitted total passed count`
- `EVIDENCE: node --test test/routing-complexity.test.js test/inference-routing-delegate.test.js | 15 passed, 0 failed, exit 0 | integrations/agents-runtime | after route-unavailable audit handling`
- `EVIDENCE: node --test test/inference-routing-delegate.test.js test/routing-complexity.test.js | 15 passed, 0 failed, exit 0 | integrations/agents-runtime | final assertion checks explicit no-dispatch audit failure message`

The 29 skipped runtime tests require Windows Job Object/native workspace add-ons unavailable to this test process. They are reported as skips, not passes.

## Limits

This proves plumbing of conservative signals into the inference delegate and retry-sensitive reclassification. It does not prove end-to-end selection among all API/OAuth routes, ACP/CLI model selection, model quality, price correctness, provider authentication, or zero-cost operation. Those remain outside this evidence and do not promote the V4.1 matrix.

An independent read-only review confirmed the new successful-route event fields improve observability, while noting that no-eligible-candidate outcomes are returned as `no_providers` with exclusions rather than persisted as a route-selection event. The route event stores no prompt. The same review confirmed CLI/ACP automatic selection and real executor/auditor identity/context separation remain unproven. A second reviewer independently reached the same overall `ROUTE-01 NOT_VERIFIED` conclusion; its attempt to inspect the final event delta was invalidated by a wrong relative path and was not counted as delta verification.

The no-eligible-candidate path now persists a bounded aggregate `delegation_route_unavailable` event without candidate identities or prompt. If that journal write fails, the delegate returns explicit `routing_audit_failed` and does not continue to provider dispatch. Both branches have focused regression coverage. This remains local code/test evidence, not provider or CLI homologation.

## Fixed-tree hashes

SHA-256 values below identify the current working-tree files; the Git HEAD remains the parent commit and is not this implementation revision.

- Matrix `PARALLAX_DZ23_MATRIZ_V4.1.csv`: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`
- `integrations/agents-runtime/src/delegate.js`: `3C450A9402D43788CA5F1C18FE290F099FA3E2704109231799E60F5B485D53F6`
- `integrations/agents-runtime/src/mission-dag.js`: `66B996F09924EE6A332EB5CFB2C0C0585124D788B0F57F869F881DA9576A74FE`
- `integrations/agents-runtime/src/routing-complexity.js`: `A887763624083F71FA90D450C574731B4F132AD922BF8DF368D861E2C819F6B4`
- `integrations/agents-runtime/test/routing-complexity.test.js`: `443DFAA485B0CF06A754C455455F5881A413F59F1643CB3DBF24F35EF03DD1AE`
- `integrations/agents-runtime/test/inference-routing-delegate.test.js`: `1CC1D6DA3314B700780DB3E942DE96D19E7AB191F5DBDA21C3BEC533B9AE5D31`
- `integrations/agents-runtime/test/roadmap-420.test.js`: `8EB5D8B8C290B6772E79589F9EB194F611E3C3848377BEE21A9702B71AC82538`
