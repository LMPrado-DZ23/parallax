# ACP selection and original mission DAG

The original mission adapter now accepts 2–30 worker/reviewer nodes within a conservative subset. Each worker must have direct independent reviewer coverage. Native validation checks authorization and graph cycles. Unsupported fields and retry semantics are rejected.

The runtime now validates structured responses from ACP and CLI reviewers and ACP text nodes. Invalid output fails the task. An ACP result with staged changes and invalid output becomes uncertain for reconciliation. CLI patch workers still reject structured output because their response contract is a diff. Structured prompts are supplied to these executors.

The original adapter also preserves all native specialist roles and explicit task types. Omitted task types remain omitted so the runtime can apply its role defaults. Independent review and target restrictions remain in force.

Original nodes can now preserve validated `output_schema` definitions. Validation occurs before consent. Structured provider execution remains dependent on the runtime and has not been verified with a real provider.

Independent review found missing privacy checks and unsupported structured output for ACP/CLI. The validator now reuses runtime sensitive-data masking under automatic privacy policy. The runtime rejects structured output on ACP/CLI nodes before admission. These combinations remain unsupported until output validation is implemented for those executors. Retry limits of 1–3 are forwarded; DAG retries and structured-repair dispatch limits are distinct.

Selected ACP profiles can be checked explicitly from the mission UI through IPC and the main-process catalog. This verifies local profiles only. It does not establish provider authentication, authorize dispatch, or prove billing limits. The native consent and dispatch checks remain required.

EVIDENCE: `npm run typecheck` | PASS | 0 | After correcting the catalog adapter type.

EVIDENCE: `npm run lint` | PASS | 0 |

EVIDENCE: `npm test -- --maxWorkers=2` | PASS | 0 | 92 files, 791 passed, 1 skipped. Node localStorage and Git line-ending warnings observed.

EVIDENCE: `npm test -- --maxWorkers=2` after output schema integration | PASS | 0 | 93 files, 803 passed, 1 skipped. Typecheck and lint also passed after the change.

EVIDENCE: `npm test -- --maxWorkers=2` after privacy and retry changes | PASS | 0 | 93 files, 819 passed, 1 skipped. Build, lint and typecheck passed. Runtime ACP dispatch tests passed 20/20.

EVIDENCE: `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js` | PASS | 0 | 24 tests including valid and invalid structured reviewer output. `npm run build`, `npm run lint`, `npm test -- --maxWorkers=2` | PASS | 0 | 93 files, 818 passed, 1 skipped. Local fixture executors only.

EVIDENCE: Original specialist-role adaptation | PASS | 0 | 39 focused tests across adapter, route and MCP integration. Typecheck, lint and diff check passed. Full regression after this last change is NOT_RUN.

EVIDENCE: Per-node target selection and independent review validation | PASS | 0 | Build and full regression passed, 821 tests passed and 1 skipped. The manual consent disclosure now lists each node's destination. After this disclosure change, 52 focused tests, typecheck and lint passed. Full regression after the disclosure change is NOT_RUN.

EVIDENCE: Adaptive task capabilities expanded to general, code, review, design, security, testing, ops and summary across the UI, consent, MCP policy and runtime environment. Reviewer nodes require review capability. `npm run build`, `npm run lint`, `npm test -- --maxWorkers=2` | PASS | 0 | 823 passed, 1 skipped. `node --test integrations/agents-runtime/test/inference-routing-delegate.test.js integrations/agents-runtime/test/inference-routing-config.test.js` | PASS | 0 | 11 tests, including specialist routing with local fixture callers. Real provider authentication and performance remain unverified.

Adaptive inference now permits one stronger eligible route after a confirmed pre-effect failure. Unknown outcomes and budget denial stop dispatch. The capability levels are operator declarations. They do not establish model quality. `node --test integrations/agents-runtime/test/inference-routing-delegate.test.js integrations/agents-runtime/test/capacity-escalation.test.js integrations/agents-runtime/test/structured-output-escalation.test.js` | PASS | 0 | 28 tests with local fixture callers. Build, lint and full Vitest regression | PASS | 0 | 824 passed, 1 skipped. No real provider calls.

EVIDENCE: `npm run build` | PASS | 0 | Renderer and Electron bundles built.

EVIDENCE: focused Vitest schema and original mission tests | PASS | 0 | 47 tests. Runtime `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js` | PASS | 0 | 20 tests. Build and lint passed after privacy correction.

EVIDENCE: `npx vitest run src/main/dz23-original-mission-route.test.ts` | PASS | 0 | 3 tests, including identical mission IDs in separate projects.

NOT_VERIFIED: Real ACP container smoke with two registered profiles, external provider authentication and full original runtime parity. No paid provider calls were made. The skipped test remains unverified. No matrix requirements were promoted based solely on suite counts.

Branch `codex/v41-parallax-integration`, base HEAD `8cc94e6f148bff9c317721c68c1e2db1af08c0b5`. Local changes remain uncommitted. No push or publication.

EVIDENCE: ACP selection reserves a distinct eligible auditor before choosing the executor, including the combined declared cost ceiling. `npm run typecheck`, `npm run lint`, `npm test`, `git diff --check` | PASS | 0 | 93 files, 826 passed, 1 skipped. Two regression tests cover reserving the sole reviewer and rejecting an over-budget pair. This is local fixture evidence; real ACP interoperability remains NOT_VERIFIED.

EVIDENCE: ACP mission task_type is propagated from desktop/MCP validation to routing, consent and retry identity. Legacy requests retain code routing. `npm run build`, `npm run lint`, `npm test -- --maxWorkers=2`, `git diff --check` | PASS | 0 | 93 files, 828 passed, 1 skipped. Initial full run exposed a legacy default regression, corrected and rerun. Real provider and container interoperability remain NOT_VERIFIED.
