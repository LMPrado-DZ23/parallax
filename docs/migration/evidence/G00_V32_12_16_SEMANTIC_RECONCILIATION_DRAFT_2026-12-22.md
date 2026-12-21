# G00 semantic reconciliation draft — V3.2 §§12–16 vs V4.1 matrix — 2026-12-22

Status: ANALYTICAL, NOT INDEPENDENTLY REVIEWED, NOT CANONICAL. `TEXTUALLY_COVERED` means the V4.1 matrix has a row whose acceptance text captures the stated obligation; it does not mean the row is implemented or passed. `PARTIAL` means material overlap with omitted semantics. `ABSENT` means no explicit acceptance was located. Implementation/evidence remains `NOT_VERIFIED` for every candidate. No matrix field or status was changed.

## Evidence inspected

- Normative integrated V3.2 source `integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`, normative body lines §§12–16 = 39/42/45/48/51 (section headings are 38/41/44/47/50).
- Review snapshot: Parallax checkout `codex/v41-parallax-integration` at HEAD `bc60253`; the source file above is tracked in that checkout. The V4.1 matrix is an external snapshot at `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv`, identified by SHA-256 above; no Git revision for that external CSV is claimed.
- V4.1 matrix SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`. Inspected full acceptance, negative, evidence and profile cells for G06/G07/G10/G11, A01–A09, U02/U12/U14/U17/U18/U20/U22/U23, H01–H18 and referenced additional rows.
- V3.2 clause crosswalk drafts and candidate ledger inspected. No functional test output is claimed as semantic proof.

## §12 — observability and product

| Candidate | V4.1 rows | Relation | Residual | Evidence status |
|---|---|---|---|---|
| V32-12-PRODUCT-STATUS | U06/U12/U22/G05/G06 | PARTIAL | Matrix names UI/CLI/status and accessibility but does not require a separate per-surface proof that every displayed capability, attempt, cost/quota/artifact/block/health/routing value is fresh and reconciles to canonical durable state. | NOT_VERIFIED |
| V32-12-OBSERVABILITY | G06/G07/U08/U15/U20 | PARTIAL | Correlation/diagnostics exist as acceptance themes; metric quality definition, alert rule, readiness semantics, exporter failure and coverage/retention per sink remain. | NOT_VERIFIED |
| V32-12-COST-TRUTH | G05/U07/U08/G06/PLAN10-07/08 | PARTIAL | Reserve, route, costs, retries/review and telemetry are represented; separate UI and CLI proofs reconciling estimated/observed/subscription/unknown cost and quota, per-attempt totals and no double counting are not explicit end-to-end. | NOT_VERIFIED |
| V32-12-PANEL-AUTH | G02/U10/U17/U22 | PARTIAL | Server authorization and accessible panel actions are required. | NOT_VERIFIED |
| V32-12-EXISTING-UI | U22/U12 | PARTIAL | Desktop/narrow UI and recovery states are named. | NOT_VERIFIED |

## §13 — incremental implementation and traceability

| Candidate | V4.1 rows | Relation | Residual | Evidence status |
|---|---|---|---|---|
| V32-13-A01-BASELINE | A01/G00/G01/U01/U02 | TEXTUALLY_COVERED | A01 directly requires three-repository inventory/parity and preservation; acceptance still needs execution evidence and exact atomic backlinks. | NOT_VERIFIED |
| V32-13-A02-CONTRACTS | A02/G01–G03 | TEXTUALLY_COVERED | A02 names HostAdapter/ModelProvider/AgentRuntime, protocol versioning, compatibility and reversible migration; actual conformance remains unverified. | NOT_VERIFIED |
| V32-13-A03-POLICY-WORKSPACE | A03/G02/G08/U09/U21 | TEXTUALLY_COVERED | A03 directly requires five profile policy/isolation validation; real platform enforcement remains unverified. | NOT_VERIFIED |
| V32-13-A04-JOBS-SESSION-LEDGER | A04/G03–G06/U04/U05/U11 | TEXTUALLY_COVERED | A04 names jobs, leases, sessions and ledger; it does not itself prove integrated fault/recovery behavior. | NOT_VERIFIED |
| V32-13-A05-ADAPTERS-AUTH | A05/G05/G09/U02/U07 | TEXTUALLY_COVERED | A05 requires account/CLI/protocol/operation evidence and distinct discovery/auth/inference/execution; real routes remain unverified. | NOT_VERIFIED |
| V32-13-A06-SURFACES-SETUP | A06/G07–G09/U09/U12 | TEXTUALLY_COVERED | A06 names interface/MCP/CLI/extensions/setup and reversible config; supported-host operation evidence remains. | NOT_VERIFIED |
| V32-13-A07-MULTIAGENT | A07/G07–G09/U06/U11/U16 | TEXTUALLY_COVERED | A07 names parallel/review/correction/transfer/integration; real independent roles and authorized flow remain unverified. | NOT_VERIFIED |
| V32-13-A08-OBS-BENCH-DIST | A08/G06/G10 | TEXTUALLY_COVERED | The source assigns A08 to G06/G10: G06 covers observability, alerts and restoration; G10 covers comparable-flow benchmarking and reproduced package/license/SBOM/provenance/hash checks. Related rows G07/U14/H15/H16 are corroborating criteria, not substitutes for the source-linked G06/G10 mapping; no row is functionally verified. | NOT_VERIFIED |
| V32-13-A09-HOMOLOGATION | A09/G11/U18 | TEXTUALLY_COVERED | A09 binds claims to final SHA/installed package and independent attestation; no such final homologation is proven. | NOT_VERIFIED |
| V32-13-VERTICAL-SLICE | A07/U02/U06/U11/U16/H02/H03/H05 | PARTIAL | H02/H03/H05 cover separate real routes/runtime/fix outcomes, but no single acceptance requires the full host A→DZ23→different runtime B→isolated patch→test→result→authorized integration path. | NOT_VERIFIED |
| V32-13-TRACEABILITY | G00/U15/U17/A09 | PARTIAL | Requirement matrix, task reconstruction and checkpoints are present; complete requirement→file→test→evidence→status plus ADR/SHA bidirectional integrity is not an explicit single acceptance. | NOT_VERIFIED |
| V32-13-PRESERVE-CONCURRENT-WORK | A01/A03/A07/INT-11/PX-06 | PARTIAL | Preserve functions, protected trees and integration conflicts are covered; preserving all ongoing concurrent changes through the whole delivery sequence needs direct proof. | NOT_VERIFIED |
| V32-13-INDEPENDENT-CONTINUATION | U17/G00/G11 | PARTIAL | Checkpoint/continued engineering exists, but “no localized block stops independent tasks” and no-report-only completion need task-dependency evidence. | NOT_VERIFIED |
| V32-13-THREE-FAILED-ATTEMPTS | U17/ROUTE-01/N03 | PARTIAL | Escalation and bounded attempts are related; the exact three no-progress attempts → strategy change/escalate/record block trigger is not fully explicit. | NOT_VERIFIED |

## §14 — homologation scenarios H01–H18

| Candidate | V4.1 row inspected | Relation | Residual | Evidence status |
|---|---|---|---|---|
| V32-14-H01-INSTALL | H01 | TEXTUALLY_COVERED | H01 acceptance and preservation negative match source. | NOT_VERIFIED |
| V32-14-H02-CLAUDE-GEMINI-QWEN | H02 | TEXTUALLY_COVERED | Acceptance requires two real CLI-directed tasks and verifiable outcomes; the negative rejects an API-only route; required evidence is separate artifacts per CLI destination. Those fields match the source scenario; none is executed or passed here. | NOT_VERIFIED |
| V32-14-H03-MULTIHOST-RUNTIME | H03 | TEXTUALLY_COVERED | Independent runtime, another host→DZ23 and 3 real hosts/runtimes including Gemini/Qwen are stated. | NOT_VERIFIED |
| V32-14-H04-REVIEW | H04 | TEXTUALLY_COVERED | Acceptance requires read-only review and detection of a seeded adversarial defect; the negative is reviewer write or ignored defect; evidence is a reproduced finding plus workspace hash. All three fields match; no runtime result is claimed. | NOT_VERIFIED |
| V32-14-H05-RESCUE | H05 | TEXTUALLY_COVERED | Reproduced defect, expected red, corrected green and reverse control are explicit. | NOT_VERIFIED |
| V32-14-H06-SWARM-CONFLICT | H06 | TEXTUALLY_COVERED | Two simultaneous tasks, controlled conflict, reviewed integration and no overwrite are explicit. | NOT_VERIFIED |
| V32-14-H07-DURABLE-LIFECYCLE | H07 | TEXTUALLY_COVERED | Background/status/result/pause/resume/cancel/crash/restart/orphan and child-process negative are explicit. | NOT_VERIFIED |
| V32-14-H08-HANDOFF | H08 | TEXTUALLY_COVERED | Cross-client preservation/no duplicate effect and conditional native import are explicit. | NOT_VERIFIED |
| V32-14-H09-FALLBACK | H09 | TEXTUALLY_COVERED | Unavailable/timeout/quota, uncertain effect and late response negative are explicit. | NOT_VERIFIED |
| V32-14-H10-BUDGET | H10 | TEXTUALLY_COVERED | Concurrent last reservation and paid/unknown cost blocking are explicit. | NOT_VERIFIED |
| V32-14-H11-SECURITY | H11 | TEXTUALLY_COVERED | Named attack categories, isolated environment and cross-project negative are explicit. | NOT_VERIFIED |
| V32-14-H12-RECOVERY | H12 | TEXTUALLY_COVERED | Backup, interrupted migration, recovery, rollback and preservation of new writes are explicit. | NOT_VERIFIED |
| V32-14-H13-MCP | H13 | TEXTUALLY_COVERED | Real clients, operation families, negotiation/schema/auth/errors/events/cancel/resume/transports are explicit. | NOT_VERIFIED |
| V32-14-H14-REGRESSION | H14 | TEXTUALLY_COVERED | Full three-project function list through UI/MCP and compatible target qualification are explicit. | NOT_VERIFIED |
| V32-14-H15-RELEASE-SUPPLY-CHAIN | H15 | TEXTUALLY_COVERED | Acceptance names clean reproducible build, provenance, SBOM, license, dependency/secret checks, docs and hashes; negative rejects undeclared dependency/binary; evidence is SBOM, hash and build report. All three fields match; none is verified by this mapping. | NOT_VERIFIED |
| V32-14-H16-BENCHMARK | H16 | PARTIAL | Acceptance requires comparison to the DZ23 baseline, direct execution and codex-plugin-cc on common flows; negative rejects model/permission mismatch; evidence requires per-scenario results, variability and caveats. The V3.2 source additionally requires same task, SHA, CLI/model, access policy, environment/budget where feasible and raw samples; those equivalence dimensions are not all explicit in the matrix cells. | NOT_VERIFIED |
| V32-14-H17-INDEPENDENT-ARTIFACT-AUDIT | H17 | TEXTUALLY_COVERED | Acceptance requires a no-write independent rerun on final SHA and installed artifact; the negative rejects author-only review or stale binary; evidence is an independent report with reproduction commands. All three fields match; no audit is claimed here. | NOT_VERIFIED |
| V32-14-H18-REAL-VS-FIXTURE | H18 | TEXTUALLY_COVERED | Fixtures/local/real/external block distinctions and provenance fields are explicit. | NOT_VERIFIED |
| V32-14-CASE-EVIDENCE | G00/G11/H01–H18 | PARTIAL | Each H row has evidence requirements and shared columns exist, but completeness of per-H command/version/SHA/environment/exit/expected/observed/redacted evidence is not enforced by a verified artifact. | NOT_VERIFIED |
| V32-14-REQUIRED-COMMANDS | G07/G10/G11/U18 | PARTIAL | Applicable quality/release gates are present, but current script discovery and actual execution/exit for each required command remain to be demonstrated. | NOT_VERIFIED |

## §15 — 10/10 and delivery

| Candidate | V4.1 rows | Relation | Residual | Evidence status |
|---|---|---|---|---|
| V32-15-FULL-PROFILE-GATES | G11/U18/H11/H17 | PARTIAL | Full-profile pass, issue disposition and independent audit are represented; frozen atomic denominator is unresolved. | NOT_VERIFIED |
| V32-15-BENCHMARK-FREEZE | G10/U14/H16/U24 | PARTIAL | Pre-fixed targets/holdout/common comparison exist; complete versioned protocol and no-post-result-tuning audit remain. | NOT_VERIFIED |
| V32-15-SEPARATE-SCORES | G10/G11/U18/D11 | PARTIAL | Quality/release rubrics and critical gates exist; exact three separate plan/code/release scorecards and weights need reconciliation. | NOT_VERIFIED |
| V32-15-EXTERNAL-BLOCKER | G00/G11/U17/U18/H01–H18 | PARTIAL | External blockers are represented, but there is no per-blocker acceptance requiring named dependency, attempted verification/evidence, minimal owner action, affected requirement IDs, unblock condition and continuation of independent work. A mandatory blocker must prevent a 10/10/full-completion claim. | NOT_VERIFIED |
| V32-15-PARTIAL-PROFILE | U02/U18/H01–H18/N10 | PARTIAL | Compatibility-by-operation and profile language exist; full profile must remain the objective and blockers cannot shrink the denominator. | NOT_VERIFIED |
| V32-15-DELIVERABLE-SET | G03/G09/G10/G11/U12/U18/H01/H12/H15/H16/H17 | PARTIAL | The matrix covers deliverables in groups, but not a proven item-by-item acceptance inventory for integrated commits, installable artifact, compatibility matrix, PT/EN docs, per-host guides, security report, raw benchmark, migration/rollback, limitations and blockers, each bound to final SHA and supported profile. | NOT_VERIFIED |
| V32-15-AUTHORIZATION-CHECKPOINT | GOAL/U17/U18 | PARTIAL | No unapproved external action and checkpoint/resume concepts exist. | NOT_VERIFIED |
| V32-15-CONTINUE-TO-GATES | GOAL/G00–G11/U17 | PARTIAL | Continued engineering is required but not yet evidenced to completion or no remaining independent runnable work. | NOT_VERIFIED |

## §16 — first action and universal product

| Candidate | V4.1 rows | Relation | Residual | Evidence status |
|---|---|---|---|---|
| V32-16-READ-SOURCES | G00/U01/U23 | PARTIAL | Source snapshots/freeze exist, but this is an execution duty whose exact read/hash record is separate from product acceptance. | NOT_VERIFIED |
| V32-16-FIND-CHECKOUT | G00/U17 | PARTIAL | Baseline and checkpoint duties cover it; exact current branch/diff preservation needs current checkpoint proof. | NOT_VERIFIED |
| V32-16-AUDIT-REFERENCE | A01/U14/G10 | PARTIAL | Reference inventory and benchmark are related. | NOT_VERIFIED |
| V32-16-OFFICIAL-INTERFACES | A05/U02/U23/H02/H03 | PARTIAL | Per-target discovery/auth/compatibility is represented; official license/API/CLI terms audit for all four targets is not proven complete. | NOT_VERIFIED |
| V32-16-GAP-MAP | A01/G00/G01/H14 | PARTIAL | Parity inventory and regression are direct parents; every function→integrated behavior→test/residual mapping is not yet proven. | NOT_VERIFIED |
| V32-16-A01-A09 | A01–A09/G00/G11 | PARTIAL | A01–A09 have separate matrix rows, but this aggregate candidate lacks a single acceptance proving all subdeliveries under one full profile, final SHA and integrated artifact; retain the individual A01–A09 links and do not count the bundle as duplicate proof. | NOT_VERIFIED |
| V32-16-FIRST-SLICE | A07/H02/H03/H05/H06/H13 | PARTIAL | Scenarios cover pieces of a vertical route but no single end-to-end criterion proves all transitions on one same real task/artifact. | NOT_VERIFIED |
| V32-16-CONTINUE-SUBDELIVERIES | A01–A09/U17/G11 | PARTIAL | Sequence/gates and checkpointing are represented; complete continuation is an execution obligation, not a passed product row. | NOT_VERIFIED |
| V32-16-UNIVERSAL-PRODUCT | U01/U02/U03/U06/U23/PX-01/PX-03 | PARTIAL | Portable core, host/runtime compatibility, adapters and shared interfaces strongly overlap. | NOT_VERIFIED |

## Cross-clause candidate continuity (not additional requirements)

The §13 delivery bundles and H06–H10 scenarios do not absorb or replace distinct execution, recovery, handoff, cost and egress obligations. The obligations have separate source candidates and preliminary V4.1 relations in the earlier clause drafts. `PARTIAL` below is a documentary relation disposition; all functional evidence remains `NOT_VERIFIED`.

| V3.2 candidate | V4.1 candidate relations in clause draft | Relation | Distinct residual (not replaced by H06–H10) |
|---|---|---|---|
| V32-07-INDEPENDENT-TASKS-CONFLICTS | G04, G08, U11, INT-11, H06 | PARTIAL | File-level independence proof, serialized conflicting integration and owner-change preservation. |
| V32-07-DAG-SCHEDULING | G04, G07, U11, H06 | PARTIAL | Dependency/resource/priority/fairness behavior and blocked-descendant non-dispatch per scheduler profile. |
| V32-08-TASK-JOB-ATTEMPT-STATES | G04, U11, N02 | PARTIAL | Separate versioned TaskState/JobState/AttemptState types and legal transitions. |
| V32-08-CAS-LEASE-FENCE | G04, U04, U11 | PARTIAL | CAS, lease and fencing at every mutation/dispatch/reconciliation boundary, with stale-owner tests. |
| V32-08-PERSIST-BEFORE-EFFECT | G04, G05, U11, PLAN10-06–08 | PARTIAL | Persist-before-effect, outbox/idempotency and crash-point reconciliation; a successful fallback does not prove these invariants. |
| V32-08-PAGINATION-RETENTION | G06, U15, U20, D09 | PARTIAL | Stable pagination, size/retention policy and projection-vs-durable-state; ledger records no exact atom, and the current links are candidates only. |
| V32-08-JOB-CANCEL-TERMINAL | G04, U11, N02, H07 | PARTIAL | Confirmed durable terminal cancellation is separate from process kill, DAG propagation and status after restart. |
| V32-09-CONTEXT-ONLY-HANDOFF | U05, U17, D04 | PARTIAL | Portable context-only handoff must not claim native session/transcript continuity; H08 is an outcome scenario, not the schema/label contract. |
| V32-10-COST-QUOTA-TOKEN-UNKNOWN | G05, U08, D06, N06, PLAN10-07 | PARTIAL | One typed schema with source/window/provenance for incremental cost, quota, tokens, estimate and unknown. |
| V32-10-SHARED-BUDGET-LEDGER | G05, G04, U08, U11, PLAN10-07/08, N06 | PARTIAL | Atomic shared-budget composition across identity/project/mission/day/runtime, restart, retries and reviewers. |
| V32-10-NO-QUOTA-EVASION | U07, U08, G05, D06 | PARTIAL | Adapter-level negative for identity rotation to evade rate limits/terms, separate from ordinary fallback. |
| V32-10-MODEL-EXECUTOR-FALLBACK | U06, U07, U08, G05, G07, ROUTE-01 | PARTIAL | Model swap and executor replacement need separate identity/permission/budget behavior and failure tests. |
| V32-10-EGRESS-CLASS-DESTINATION | U08, U10, U20, G02, N04 | PARTIAL | Re-evaluate data class and destination on retry/fallback; unknown policy fails closed. |

These rows are references to candidate dispositions in the §§06–08 and §§09–11 drafts, not approved canonical atomic links. They already belong to those clause counts (38 and 22); this cross-reference adds no candidate or matrix ID. Each relation still needs exact-atom decision, applicability and evidence before G00 freeze.

## Summary and limits

- Candidate count reproduced from the complete files: the primary §12–16 ledger and its five section tables contain 56 source candidates in one-to-one correspondence; by source section: §12=5, §13=14, §14=20, §15=8, §16=9. The separate cross-clause table repeats 13 existing §07–10 candidate IDs as references and adds zero candidates. The draft reaches its final evidence statement at EOF.
- Candidates reviewed: 56. `TEXTUALLY_COVERED`: 26 (A01–A09 and H01–H15/H17–H18); `PARTIAL`: 30 (including H16); `ABSENT`: 0. A08 retains only its source-linked G06/G10 mapping; adjacent H15/H16/G07/U14 rows are not substituted as its source mapping.
- For each `TEXTUALLY_COVERED` candidate, the direct matrix cells `Critério de aceite`, `Caso negativo`, `Evidência exigida` and `Perfil e ambiente` were compared for each listed V4.1 ID. `Perfil e ambiente` is blank for the A01–A09/H01–H18 rows; no platform/profile applicability is inferred. H02/H04/H15/H17 notes state the compared acceptance, negative and evidence semantics; H16 remains PARTIAL because benchmark equivalence details are missing from the direct cells. `TEXTUALLY_COVERED` confirms only textually corresponding acceptance, not implementation, evidence execution, profile applicability or release pass. An ID mention alone never establishes the classification.
- Across §§03–16, 144/144 provisional candidate rows currently have written documentary dispositions (28 + 38 + 22 + 56). This count is not the canonical denominator and may change after deduplication/refinement.
- Matrix remains unchanged: 132 unique IDs, all `NOT_VERIFIED`; `ID atômico vinculado` blank for all rows. No status or link was promoted.
- Independent review of these semantic decisions and the required DeepSeek/Qwen review remain outstanding. No provider call was made.

EVIDENCE: exact source/matrix hashes above; listed matrix rows inspected directly. This is documentary semantic comparison, not product verification.
