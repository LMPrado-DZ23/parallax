# Independent review of G01 / ROUTE-01 candidate links

## Scope and disposition

Read-only semantic review of `G01_ROUTE01_ATOMIC_CROSSWALK_DRAFT_2026-12-25.md`, the V4.1 matrix, source aliases and referenced local evidence. The crosswalk does not explicitly identify Hooke as author; the review identifies the document by its path and content. No matrix approval or promotion is recommended. G01 and ROUTE-01 remain `NOT_VERIFIED`.

The observed base HEAD was `235afffe4a064b08ff5f170bc977a5ff03864e00`. Local worktree changes exist, so HEAD alone does not identify the tested content. This review did not rerun tests.

## G01 findings

| Links | Disposition | Gap |
|---|---|---|
| G01:01 | Pending | Define and check the nine glossary terms across contracts. |
| G01:02 | Partial | Local revision checks do not establish real-client negotiation and supported-version policy. |
| G01:03–04 | Partial | Top-level schema comparison does not establish recursive constraints, responses and error equivalence for every tool. |
| G01:05–06 | Partial | Handshake, capabilities, listing, calls, progress and cancellation need transport/client coverage. Safe cross-request HTTP cancellation remains unproven. |
| G01:07–09 | Pending | Record real-client selection, authorization, availability and version-specific smoke evidence. |
| G01:10–11 | Pending | Separate fixtures from real smoke tests and cover supported OS/runtime/architecture cells. |
| G01:12 | Partial | The draft proposes stdout protocol verification without a specific result in this round. |
| G01:13 | Aggregate | Derive the gate from individual results to avoid double counting. |
| G01:14–16 | Partial | Verify breaking-change versioning and inventory actual DZ23 clients, distinguishing best-effort additions. |

`G01_MCP_SCHEMA_CROSSWALK_2026-12-22.md` records ten differing tools and the incompatible `patch_validate` flow. `G01_MCP_PROGRESS_AND_CANCEL_RECHECK_2026-12-22.md` distinguishes local stdio cancellation and progress from HTTP and commercial-client gaps. Neither proves the complete G01 gate.

## ROUTE-01 findings

| Candidate | Disposition | Gap |
|---|---|---|
| R01-C01 | Partial | Unit tests cover weights and thresholds; the ACP adapter uses a subset of structural signals. |
| R01-C02 | Partial | Verify risk derivation for the actual node prompt as well as mission goal and acceptance criteria. |
| R01-C03 | Partial | Local exclusions are tested; real authorization, authentication and availability need per-profile evidence. |
| R01-C04 | Partial | Local cost ordering and stable ties are tested; declared cost is distinct from observed billing. |
| R01-C05 | Partial | Prelaunch fallback is tested. Local correction of invalid structured output followed by eligible escalation remains unproven. |
| R01-C06 | Partial | Uncertain effects and deadlines have local tests. Demonstrate all budget ceilings together at escalation. |
| R01-C07 | Partial | Declared identities differ in tests; actual model diversity remains unverified. |
| R01-C08 | Partial | Read-only review fixtures exist. Verify isolated context, including exclusion of executor rationale, for real profiles. |
| R01-C09 | Partial | ACP and inference contracts are separate in structure; link authorization and execution evidence for each class. |
| R01-C10 | Partial | Local selection explanations exist; presentation and escalation triggers need per-profile evidence. |

## Priority findings

1. **REV-01 — escalation coverage.** `ACP_ROUTE_FEASIBLE_FALLBACK_20261224.md` explicitly limits demonstrated fallback to pre-effect failures. `acp-mission-executor.test.js` around line 601 tests prelaunch fallback. Require a test of the complete eligible sequence, confirmed no effect and remaining budget before promoting C05/C06.
2. **REV-02 — risk signal provenance.** `src/main/dz23-acp-adaptive-route.ts` around lines 69–83 derives initial risk from the goal and acceptance criteria. Node prompt content is absent from that text. Test a risk appearing only in a node prompt and verify conservative classification before dispatch.
3. **REV-03 — semantic linkage.** G01 client selection, conditional access, aggregate gate and best-effort scope require distinct dispositions. C03/C07/C08 likewise require separate eligibility, identity and isolation evidence. A thematic link alone cannot establish equivalence.

## Evidence limits

The draft reports 53 passing Vitest tests and 16 passing Node tests for its local run. Those are documentary results, not independently rerun results in this review. Structural checks of 823 source candidates and 132 matrix IDs establish traceability only. They do not establish a functional denominator or prove real-client interoperability. No matrix, source code or status was changed by this review.
