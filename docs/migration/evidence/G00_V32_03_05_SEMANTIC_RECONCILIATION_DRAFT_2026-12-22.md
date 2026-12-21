# G00 semantic reconciliation draft — V3.2 §§03–05 vs V4.1 matrix — 2026-12-22

Status: ANALYTICAL, NOT INDEPENDENTLY REVIEWED, NOT CANONICAL. The labels `PARTIAL` and `ABSENT` below classify semantic overlap of the V3.2 candidate with the current V4.1 row text only. Every implementation/evidence status remains `NOT_VERIFIED`. No matrix cell or requirement status was changed.

## Evidence inspected

- Matrix snapshot: `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`; 132 unique rows; every row state `NOT_VERIFIED`; `ID atômico vinculado` blank in all 132 rows.
- Candidate source: four V3.2 ledgers and the candidate link index CSV. Index extraction is ID mention only and is not semantic proof.
- For each proposed parent, inspected full `Critério de aceite`, `Caso negativo`, profile columns and evidence fields. Detailed text remains in the matrix source; classifications below state the material overlap and residual.
- V3.2 literal source SHA-256: `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`, §§03–05, lines 11–18.

## Candidate-by-candidate disposition

| Candidate | V4.1 rows inspected | Semantic relation | What the V4.1 acceptance does cover | Residual not covered / next atomization | Verification status |
|---|---|---|---|---|---|
| V32-03-CONTRACT-HOST | G01, U01, U02 | PARTIAL | MCP/CLI/client compatibility and vendor-independent portable core. | No explicit HostAdapter contract/events or adapter add/remove conformance test. | NOT_VERIFIED |
| V32-03-CONTRACT-MODEL | G01, U07, U08, G05, ROUTE-01, H10 | PARTIAL | Versioned client/provider routes, separation from shell authority, budget and route cases. | No complete typed common inference contract covering the §03 error categories (transport, authorization, configuration and quota); do not attribute universal streaming/cancel requirements to §03 itself. Other clauses may independently require per-operation streaming/cancel evidence. | NOT_VERIFIED |
| V32-03-CONTRACT-RUNTIME | G01, U06, INT-10, H18 | PARTIAL | Server validation of agent identity/capabilities/results; adapter homology and truthful evidence labels. | No unified invoke/result envelope proving state, optional exit code, ordered events, usage/cost including `unknown`, hashed artifacts, diff, tests and limitations with runtime/profile evidence. | NOT_VERIFIED |
| V32-03-CONTRACT-ORCHESTRATOR | G01, G04, U03, U11 | PARTIAL | MCP compatibility, durable dependencies, four modes and durable parallelism. | Common policy/orchestrator envelope across modes, lease ownership and contract-level correlation are not fully stated in the row criteria. | NOT_VERIFIED |
| V32-03-CONTRACT-JOB-SESSION | G03, G04, U05, U11 | PARTIAL | Local memory/migration, durable queue/recovery and portable context. | JobStore and SessionStore remain separate types/contracts; native-session and migration conformance residual. | NOT_VERIFIED |
| V32-03-CONTRACT-BROKERS | G02, G08, U09, U10, U21 | PARTIAL | Server-side project/action permission, workspace/tool controls and effect boundaries. | Explicit WorkspaceBroker and CredentialBroker contracts, opaque credential references and profile-scoped broker conformance are not fully covered. | NOT_VERIFIED |
| V32-03-CONTRACT-BUDGET | G05, U08, PLAN10-07, PLAN10-08 | PARTIAL | Pre-send exposure ceiling, route selection, concurrency and retry/reviewer accounting. | BudgetLedger schema/API and dispatch-to-settlement envelope fields are not stated as a common contract. | NOT_VERIFIED |
| V32-03-CONTRACT-ARTIFACT-AUDIT | G06, U15, U20 | PARTIAL | Correlated diagnostics, reconstructable events and data policy. | ArtifactStore ownership/hash/ACL/retention distinct from AuditSink integrity/access is not fully specified. | NOT_VERIFIED |
| V32-03-CONTRACT-VERSION-MIGRATION | G01, U23 | PARTIAL | Versioned schemas, older-client negotiation and migration/deprecation intent. | No complete public-interface inventory or round-trip migration compatibility matrix/rollback acceptance. | NOT_VERIFIED |
| V32-03-ENVELOPE-IDENTITY | G02, G04, U04, U11, N02 | PARTIAL | Principal/project authz, durable task identity, transfer epochs and separate state machines. | Does not require all listed IDs/correlation fields to propagate request→mission→task→job→attempt→result. | NOT_VERIFIED |
| V32-03-ENVELOPE-AUTH-CONTEXT | G02, G08, U10, U21 | PARTIAL | Trusted identity, project isolation, approved workspace/effect boundaries. | Immutable binding among principal, workspace_ref, base_sha and policy_ref through attempt/integration is not explicit. | NOT_VERIFIED |
| V32-03-ENVELOPE-CONTROL | G04, G05, U08, U11 | PARTIAL | Deadline-adjacent durable expiry, budgets, route and retry controls. | Complete propagation of capabilities/deadline/idempotency/budget/provenance and payload-conflict rejection remains residual. | NOT_VERIFIED |
| V32-03-RESULT-EVIDENCE | G01, G06, G07, U15, H18 | PARTIAL | Result/error compatibility, correlated diagnostics, agent quality and evidence honesty. | No common result envelope with optional exit code, event ordering, hashes/diff/tests/limitations and usage `unknown`. | NOT_VERIFIED |
| V32-03-ERROR-TAXONOMY | G01, G04, G05, U08, N02 | PARTIAL | Protocol errors, retry/route failures and distinct mission/process states. | Transport/auth/config/execution/quota/cancel/invalid-result categories and effect-certainty/retryability are not all explicit. | NOT_VERIFIED |
| V32-04-COMPATIBILITY-CELL | G09, U02, U13, U23 | PARTIAL | Discovery and compatibility by provider/client/version/method/operation, install and deployment profiles. | No complete independent host×runtime×OS×transport×operation cell inventory or status evidence. | NOT_VERIFIED |
| V32-04-CAPABILITY-VERIFICATION | U02, U06, U07, G09, H02, H03, H13 | PARTIAL | Discovery/auth/capability distinction and selected real client/runtime/MCP homologation cases. | Install, patch, tools, tests, streaming, background, resume, import/export and cost still need per-cell evidence; not every P0/P1 operation is represented by a passed H. | NOT_VERIFIED |
| V32-04-STATUS-SEMANTICS | U02, U13, N01, N07 | PARTIAL | Distinguishes discovery/auth/authorization/proof and compatibility layers. | Required V3.2 enum migration (`VERIFIED_REAL` vs `FIXTURE_ONLY` etc.) and non-promotion rules need an explicit schema and tests. | NOT_VERIFIED |
| V32-04-OFFICIAL-INTERFACE | U02, U07, U23, H02, H03 | PARTIAL | Official auth/method discovery and versioned real-operation homologation intent. | No universal per-CLI official-doc/flag provenance requirement or negative acceptance for cookie/login/quota bypass in the matrix row. | NOT_VERIFIED |
| V32-05-CANONICAL-SURFACES | G01, U03, U09, U12, U16 | PARTIAL | MCP/CLI/client preservation, mission-mode parity, tools and installation UX. | Host-native plugin/skill/slash parity and operation-by-host mapping are not comprehensively accepted; exact slash syntax remains conditional. | NOT_VERIFIED |
| V32-05-SETUP-LIFECYCLE | G09, U12, U19, H01 | PARTIAL | Guided idempotent setup/diagnosis/uninstall and clean lifecycle acceptance. | Auth-state secrecy, upgrade/rollback for every declared host/OS and non-overwrite behavior need explicit per-target outcomes. | NOT_VERIFIED |
| V32-05-NATURAL-EXPLICIT-DELEGATION | G05, U03, U06, U08, ROUTE-01 | PARTIAL | Four modes, eligible route choice and agent contract. | Natural and explicit input must resolve the same authorized envelope, role/task/scope and fail safely when target unavailable. | NOT_VERIFIED |
| V32-05-WAIT-BACKGROUND | G04, U11, H07, N02 | PARTIAL | Durable jobs, lifecycle and separate state concepts. | `wait` vs `background` semantics and no-daemon non-persistence boundary are not individually accepted in matrix text. | NOT_VERIFIED |
| V32-05-FRESH-RESUME | G03, G04, U05, U11, H07, H08 | PARTIAL | Fresh durable mission/context and restart/handoff scenarios. | Explicit fresh/resume input distinction, authorized checkpoint requirement and uncertain-effect reconciliation per resume path remain. | NOT_VERIFIED |
| V32-05-DEADLINE-POLICY | G02, G04, G05, U08, U11 | PARTIAL | Authorization, expiry/queue/budget and safety policy themes. | Deadline and policy as independent request fields, propagation/enforcement and timeout-vs-effect ambiguity not fully stated. | NOT_VERIFIED |
| V32-05-REVIEW-RESCUE | G07, G08, G11, U16, H04, H05 | PARTIAL | Independent/adversarial review, workspace restrictions, defects and integrated acceptance scenarios. | Review read-only default and rescue minimal patch lifecycle must be checked as distinct operations/profile states. | NOT_VERIFIED |
| V32-05-TRANSFER-STATUS-RESULT | G03, G04, G06, U04, U05, U11, U12, H08 | PARTIAL | Authority transfer, context, durable job state and product status. | Shared authorized operation contract for transfer/status/result, stable IDs, effect uncertainty and cross-project denial remains. | NOT_VERIFIED |
| V32-05-CANCEL-PAUSE | G04, U04, U11, U22, H07 | PARTIAL | Durable cancel/recovery, ownership transfer, user experience and lifecycle homologation. | Separate idempotent pause/cancel/resume transition acceptance and process-vs-job terminality remain. | NOT_VERIFIED |
| V32-05-REVIEW-GATE | G05, G07, G11, U08, H04, H10, ROUTE-01 | PARTIAL | Quality gate, route/cost policy and release homologation. | Review-gate default-off, bounded rounds/budget and manual termination criteria are not all explicit in one acceptance. | NOT_VERIFIED |

## Summary and decision boundary

- Candidates analyzed: 28; proposed `PARTIAL`: 28; `ABSENT`: 0; `CONFIRMED`: 0.
- `PARTIAL` means matrix text has a meaningful overlap but lacks one or more V3.2 semantics. It does not mean implemented, verified or acceptable.
- No exact equivalence was proven. All evidence/status remain `NOT_VERIFIED`; the V4.1 matrix remains unchanged.
- Before canonical linkage, an independent reviewer must inspect each comparison at the exact matrix snapshot and validate profiles/applicability. Then either add residual atom(s) while preserving existing IDs, or document exact semantic equivalence with explicit acceptance mapping.
- This is not the required DeepSeek/Qwen review and cannot satisfy REV-01.

EVIDENCE: matrix CSV SHA listed above; inspected full acceptance and negative-case cells for every ID listed in the per-candidate table, using the source snapshot directly. This is document-level semantic analysis only; no runtime/test result is claimed.
