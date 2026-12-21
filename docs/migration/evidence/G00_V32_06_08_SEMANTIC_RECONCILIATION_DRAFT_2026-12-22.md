# G00 semantic reconciliation draft — V3.2 §§06–08 vs V4.1 matrix — 2026-12-22

Status: ANALYTICAL, NOT INDEPENDENTLY REVIEWED, NOT CANONICAL. `PARTIAL` means the cited V4.1 criterion has material overlap but misses one or more V3.2 acceptance semantics. `ABSENT` means no explicit corresponding acceptance was found in inspected V4.1 row text. These are source-comparison labels only: implementation/evidence remains `NOT_VERIFIED`. No canonical matrix field was modified.

## Evidence inspected

- Matrix `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`; full acceptance, negative case, profile and evidence cells were inspected for each row below.
- Candidate source: V3.2 §06–08 ledger and clause crosswalk drafts; literal V3.2 source SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`, lines 20–26.
- Matrix remains 132 unique rows, all `NOT_VERIFIED`; all `ID atômico vinculado` fields are blank. This document does not promote any ID.

## Candidate-by-candidate disposition

| Candidate | V4.1 rows inspected | Relation | Existing overlap | Residual acceptance not covered |
|---|---|---|---|---|
| V32-06-PROFILE-ANALYSIS | U03, U07, U09, U21 | PARTIAL | Four modes, no implicit shell from model provider, tool permission boundaries. | Named ANALYSIS_ONLY profile and blanket negative for shell/write/egress in all paths. |
| V32-06-PROFILE-REVIEW | G07, G08, U21, H04 | PARTIAL | Reviewer write denial and independent review scenario. | Read snapshot/base binding and proof no mutation through every delegated/plugin path for a defined READ_ONLY_REVIEW profile. |
| V32-06-PROFILE-PATCH | G08, U11, U21, H05 | PARTIAL | Approved patch paths, origin preservation and defect correction. | Persisted manifest/base/write scope on isolated copy, with conflict and rollback proof per platform. |
| V32-06-PROFILE-ISOLATED-EXEC | G08, U09, U10, U21, H11 | PARTIAL | Process/disk/time/memory/network boundaries and attack cases. | Explicitly require independently verified OS/container/VM isolation per profile; worktree/allowlist alone explicitly insufficient. |
| V32-06-PROFILE-INTEGRATION | G08, G11, U04, U09, U11 | PARTIAL | Preserve owner tree; authority transfer; integrated review and gates. | Approval bound to identity/action/params/scope/base/expiry and explicit denial if approval absent or changed. |
| V32-06-BROKER-AUTHORITY | G02, U07, U09, U21 | PARTIAL | Server authorization, inference does not imply shell, tool provenance/scope and separate effects. | A concrete broker contract and proof every tool path passes through the broker before effect. |
| V32-06-WORKSPACE-BASE-MANIFEST | G08, U05, U11, PX-06 | PARTIAL | Approved paths, preserved tree, context refs and conflict handling. | Per-task manifest + base SHA enforcement before/during/after writes and at integration. |
| V32-06-CREDENTIAL-RESOURCE-ISOLATION | G02, G05, G08, U07, U10, U21 | PARTIAL | Identity/project separation, exposure ceilings and runtime resource limits. | Credential mounts/opaque broker refs plus every CPU/RAM/disk/process/time limit bound to runtime/project and tested. |
| V32-06-NETWORK-HOST-BOUNDARY | G08, U09, U10, U21, H11 | PARTIAL | Network/tool limits, project isolation and attack homologation. | Network denied by default where possible, per-profile egress proof, and explicit no indiscriminate socket/home/SSH mounts. |
| V32-06-PROCESS-CANCEL-EFFECT | G04, G08, U04, U11, H07, H09 | PARTIAL | Fencing, task recovery, cancel/process-survivor negative and route recovery. | Distinct confirmed OS process-tree termination from graph/job cancellation, with external effect uncertainty persisted. |
| V32-06-DIFF-APPROVAL | G08, G11, U04, U09, U11 | PARTIAL | Path-bound patch, authority and final integration gates. | Approval bound to exact diff/base SHA and invalidated by any change; integration serialized only after profile gates. |
| V32-07-MISSION-OWNER-FENCE | G04, U04, U11 | PARTIAL | Durable queue, fencing and atomic ownership transfer. | One owner/lease epoch required across all mission mutations and dispatch, including multi-host concurrent controllers. |
| V32-07-DAG-SCHEDULING | G04, G07, U11, H06 | PARTIAL | Persistent dependent/parallel tasks, quality and conflict scenario. | Resource/priorities/fairness/runtime caps and descendant cancellation policies need separate measurable criteria. |
| V32-07-CAPABILITY-INVENTORY | U02, U06, U09, U19, INT-04 | PARTIAL | Discover installed/authenticated/authorized/proven capabilities; catalog lifecycle and origin/license. | Specialist role advertisement and full observed runtime/model/version/license/capability evidence per real agent. |
| V32-07-EVIDENCE-BASED-ROUTING | G05, G07, U06, U07, U08, ROUTE-01 | PARTIAL | Model/agent eligibility and complexity/cost/quality/latency route themes. | Observed agent competence/context/availability/risk routing and provenance-bound sanitized explanation for executor selection. |
| V32-07-INDEPENDENT-TASKS-CONFLICTS | G04, G08, U11, INT-11, H06 | PARTIAL | Parallel independent tasks, serial conflicts, no overwrite and conflict scenario. | Verified file-level independence and serialized integration with controlled competing authors for each supported workspace. |
| V32-07-INDEPENDENT-AUDITOR | G07, G08, G11, U21, H04, H17, PLAN10-09 | PARTIAL | Independent review, reviewer write denial and audit separate from executor. | Distinct verified principal/context and explicit limitation when independent model/provider unavailable; consensus never substitutes required test. |
| V32-07-BOUNDED-DEBATE | G07, U08, U17, N05 | PARTIAL | Quality/review, budget and decision-divergence records. | Predeclared round cap, convergence/stop criteria and preservation of dissent under disagreement/invalid/unavailable cases. |
| V32-07-RECURSION-CYCLE | G04, G05, U06, U08, U21, N03, ROUTE-01 | PARTIAL | Cycle/depth/recursion, budget and escalation limit themes. | Shared ancestry/fan-out budget across harness cycles and concurrent child delegations, with persistence and direct negatives. |
| V32-07-NO-FIXED-PERCENT | G05, U08, ROUTE-01 | ABSENT | Candidate eligibility and complexity routing are specified. | No inspected V4.1 criterion explicitly prohibits artificial fixed delegation percentages; preserve as V3.2 residual pending independent review. |
| V32-08-TASK-JOB-ATTEMPT-STATES | G04, U11, N02 | PARTIAL | Durable tasks, retries/recovery and separate process/task/mission state warning. | Explicit three-level TaskState/JobState/AttemptState schema and legal transitions for `unknown_effects`/`orphaned`. |
| V32-08-CAS-LEASE-FENCE | G04, U04, U11 | PARTIAL | Fencing, competing instances, transfer epochs and recovery. | CAS/lease/fence required at every durable mutation, dispatch, cancellation and reconciliation boundary. |
| V32-08-PERSIST-BEFORE-EFFECT | G04, G05, U11, PLAN10-06–08 | PARTIAL | Persisted queue, reserve-before-send and retry/settlement accounting. | Crash matrix at intent/reservation/dispatch/effect/receipt; local idempotency does not prove remote deduplication. |
| V32-08-RESTART-ORPHAN-PAUSE-CANCEL | G04, G06, U11, U17, H07 | PARTIAL | Restart, durable recovery, status and lifecycle scenarios. | Separate requested/confirmed cancel, pause, live process, orphan and uncertain external effect transitions; status persists after restart. |
| V32-08-RETRY-DLQ | G04, G05, U08, U11, H09 | PARTIAL | Retry/fallback, quota/timeout and durable job recovery themes. | Separate provider-call retry from whole-job retry; `Retry-After`, DLQ/redrive auth and timeout-after-dispatch uncertainty. |
| V32-08-RUNTIME-CHANGE-UNCERTAIN | G04, G05, U11, H09 | PARTIAL | Prevent repeat after effect and bound route fallback. | Explicitly block executor replacement on unknown effect and specify/test at-least-once scope; no exactly-once presumption. |
| V32-08-PAGINATION-RETENTION | G06, U15, U20, D09 | PARTIAL | Safe diagnostics, trace reconstruction, privacy and retention. | Stable pagination, size limits and job/event retention semantics; memory-age decision does not specify job/log retention. |
| V32-08-DAEMON-BACKGROUND | G04, G09, U12, U17, H07 | PARTIAL | Durable job lifecycle and installation/profile concepts. | Promise survival only with authorized verified daemon; explicit stdio-only no-survival negative. |
| V32-08-CRASH-MATRIX | G03, G04, G06, G08, U11, H07, H12 | PARTIAL | Recovery, backup, runtime limits and restart scenarios. | Deterministic fault points for disk-full, lock expiry, conflict, artifact/integration and post-effect crash per backend/platform. |

## Summary and decision boundary

- Candidate rows reviewed: 29; `PARTIAL`: 28; `ABSENT`: 1; `CONFIRMED`: 0.
- `ABSENT` is a documentary finding for the prohibition on fixed delegation percentages, not a judgment that the product lacks every part of routing.
- No candidate is promoted. All evidence states remain `NOT_VERIFIED`; the canonical matrix remains unchanged.
- This review is internal documentary analysis, not DeepSeek/Qwen review and not a runtime test. A distinct independent semantic review is still needed before any canonical links or denominator freeze.

EVIDENCE: exact matrix SHA above; full acceptance, negative, profile and evidence cells inspected for each listed row. No implementation/test result was used as proof.
