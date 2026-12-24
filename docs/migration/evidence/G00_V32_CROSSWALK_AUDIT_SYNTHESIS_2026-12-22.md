# V3.2 clause crosswalk audit synthesis — 2026-12-22

## Scope and status

Four delegated read-only subaudits covered V3.2 §§03–16 in non-overlapping ranges; §§01–02 were checked against the existing complementary reconciliation table. Reviewers did not edit files or run product tests. None of these reviews is a DeepSeek/Qwen provider review. They are internal evidence checks only.

**Decision:** none of the V3.2 drafts is ready to become a canonical G00 crosswalk. Preserve all source obligations and all current draft rows as `NOT_VERIFIED`; do not promote or delete an ID based on a thematic link. The 132-row V4.1 matrix remains an index, with zero atomic links, and the official denominator is still unresolved.

## Consensus findings

1. **V3.2 source must stay primary for its new requirements.** Existing crosswalks often cite V3.1 candidate IDs. Add explicit V4.1 backlinks at the atomic level, but retain any obligation that has no proven V4.1 equivalent as a new V3.2 delta.
2. **Split product outcomes from execution/process gates.** This is material in §§01–02, §13 and §16. A process checklist cannot count as an implemented universal product outcome; conversely, an existing feature does not prove that a required workflow was executed.
3. **Apply requirements by profile and combination.** Do not infer blanket support from a provider name. At minimum, bind operation evidence to host × runtime/provider × version × OS/transport × operation/profile where that distinction changes behavior.
4. **Every candidate atom needs source line, identity, applicability, measurable acceptance, positive and negative verification, dependencies and evidence.** Existing drafts have useful groupings, but several still combine independent behaviors and lack executable negative tests.
5. **Aliases are relationships, not permission to merge.** Preserve separate tests for distinct boundaries even when their components are adjacent.

## Clause-specific candidate split

| V3.2 clause | Candidate atoms that need separate accounting | Important unresolved boundary |
|---|---|---|
| §01 | precedence/conflict handling; preservation of prior GOAL and work; authorization; official-reference/version/license/API audit; benchmark-backed claims | mission execution duty vs product acceptance; preserve the historical 127 IDs from the original source artifact |
| §02 | harness-neutral host; explicit and automatic agent selection; dispatch/return/integration/test flow; separation of model, executor, mission memory and private transcript; existing MCP compatibility | universal product outcomes vs candidate V3.1 thematic links |
| §03 | each named architecture boundary; public contract/migration; schema validation; identity/correlation fields; result envelope; secret redaction; each error class | field/contract/error are separate acceptances and negatives |
| §04 | each host/runtime/provider/OS/transport/operation combination; install/auth/inference/execution/tool/stream/background/cancel/resume/import/export/cost; official CLI interface restrictions | proposed status enums and P0/P1 scope are not yet approved per profile |
| §05 | every canonical operation; setup reversibility; natural vs explicit routing; wait/background/fresh/resume/deadline/policy; review/rescue/transfer/status/result/cancel/pause | slash syntax is a proposed UX, not a universal exact syntax requirement; prove each announced host surface |
| §06 | five execution profiles; broker authority; workspace/base SHA; filesystem/network/credential/resource isolation per platform; allowlisted process arguments; cancellation/process tree; approved integration/rollback | worktree presence is not an OS sandbox; process cleanup differs from durable job state |
| §07 | owner/lease/fencing; DAG and scheduling; capability inventory; model/runtime routing; task independence/conflict integration; distinct reviewer identity/context; bounded debate; recursion; no fixed delegation percentages | reviewer separation is distinct from read-only enforcement; scheduler and cross-harness cycles need direct tests |
| §08 | task/job/attempt/effect state; persist-before-dispatch; idempotency; CAS/fencing; crash recovery; uncertainty reconciliation; retry/DLQ; pause/cancel; pagination/limits/retention; daemon profile | `orphaned` is not unknown external effect; whole-job retry differs from provider-call retry; daemon survival is conditional |
| §09 | portable session store/schema; backend-specific concurrency; checkpoint fields/round-trip; opaque native handle binding; consented transcript transfer; context-only fallback; cross-host handoff; injection/privacy | native continuation is not a context handoff; transcript is not checkpoint; pair/direction/platform applicability is unresolved |
| §10 | auth route/terms; credential broker; quota/cost/tokens/unknown; routing inputs; no-spend authorization; atomic reserve/settle/reconcile; hierarchical ledger; retries/review cost; model vs executor fallback; egress | quota is not cost; unknown cost is not zero; model fallback is not agent-runtime fallback |
| §11 | threat model per surface; server-side authn/authz; project/account isolation by store; local stdio boundary; remote transport/protocol; each threat/control; approvals; no weakening; redaction/encryption/retention/delete/restore/audit | threat classes and storage/control types need separate negative tests; remote requirements do not transfer to local profile |
| §12 | capability/status freshness; job/progress/attempt/artifact/block visibility; known/unknown cost; routing explanation; logs/metrics/alerts/health; conditional UI/RBAC/CSRF/accessibility | status truth and telemetry are not aliases; UI, transport and roles determine applicability |
| §13 | A01–A09; early vertical slice; traceability/ADR/checkpoint/SHA; preservation; independent work; bounded failed-attempt response | delivery gates vs product outcome; source-declared vs analytical links |
| §14 | each H01–H18 by required host/runtime/platform/profile; exact command/version/SHA/expected/observed/artifact; benchmark method; installed-package audit | CI/workflow names do not prove a case; host/platform applicability and benchmark parameters remain open |
| §15 | full-profile MUST gates; critical/high issue disposition; regressions; claims; independent review; separate plan/code/release scores; artifacts; rollback; publication/cost boundary | no weighted score can bypass a required blocked scenario; package and installed artifact each need evidence |
| §16 | actual baseline/audit; official reference/license review; gap map; A01–A09 integration; first vertical slice; continued gates; replaceable executor and universal product | replaceable implementation is not the same as universal behavior; define the supported host/runtime/operation/profile matrix |

## Cross-clause non-duplication rules

- §06 owns process-tree/OS isolation; §07 owns DAG descendant scheduling and conflict serialization; §08 owns durable job/effect state and recovery.
- §06 owns the read-only filesystem boundary; §07 owns executor/auditor identity and context separation.
- §03 owns contracts and error semantics; §04 owns compatibility cells; §05 owns user-visible operations and host surface.
- §09 owns checkpoint/session/transcript lifecycle; §10 owns cost and credential accounting; §11 owns threat/control enforcement.
- §12 owns truthful product status/telemetry, not durable job state itself.
- §13–§16 include mission/delivery obligations; keep their process-gate evidence distinct from the product behaviors they require.

## Limits and next G00 action

The six clean source/baseline worktrees were rechecked at their recorded SHAs, each with an empty Git status. This verifies the snapshot checkout state, not functional parity. `npm run check:goal-sources` and `verify-g00-atomization-parity.mjs` passed structurally, but neither freezes semantic equivalence. Historical V4.0 127-ID provenance is still unresolved.

DeepSeek/Qwen REV-01 remains `PENDENTE_NOT_EXECUTADA`. The currently connected `dz23_subagents` provider inventory lists configured DeepSeek and Qwen models, but `cost_estimate` returned `max_total_cost_usd: null` and `price_source: unknown`; no provider call was made. The local AI Bridge execution flag is false. Do not invoke either provider under the no-additional-cost instruction until a no-cost route is verified or the owner changes the boundary.

**Next action:** build a reviewed candidate atom ledger beginning with §§03–05. For each candidate, preserve source line and wording, separate product outcome from process gate, classify `BOUND`, `UNBOUND` or `CANNOT_CHECK` against current V4.1 atoms, assign profile/applicability and positive/negative acceptance evidence, and preserve unsupported semantics as explicit new deltas. Then reconcile §§06–16. Do not freeze a denominator or promote matrix rows until the ledger and review requirements are resolved.
