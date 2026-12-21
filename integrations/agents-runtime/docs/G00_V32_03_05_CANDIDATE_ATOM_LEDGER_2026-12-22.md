# G00 V3.2 §§03–05 atomic candidate ledger — 2026-12-22

Status: WORKING CANDIDATE LEDGER. Not normative, not independently reviewed, and does not freeze the G00 denominator. Every row remains NOT_VERIFIED. No V4.1 matrix status is promoted by this ledger.

## Provenance

- Normative source in integrated snapshot: `integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`; source lines 11–18 (§§03–05).
- Candidate crosswalks: `G00_V32_CLAUSE03_CONTRACT_CROSSWALK_DRAFT.md`, `G00_V32_CLAUSE04_COMPATIBILITY_CROSSWALK_DRAFT.md`, `G00_V32_CLAUSE05_UX_PARITY_CROSSWALK_DRAFT.md`.
- Related V4.1 destinations are potential mappings only, per the Plan V4.1 clause crosswalk. Mapping status below is `CANDIDATE` until exact atomic equivalence is proven.
- Acceptance and test descriptions below are proposed verification obligations derived from the source, not observed results.

## Candidate atoms

| Candidate | Source | Atomic obligation candidate | V4.1 relation candidate | Applicability | Acceptance evidence required | Status |
|---|---|---|---|---|---|---|
| V32-03-CONTRACT-HOST | §03, L12 | Separate harness integration behind HostAdapter contract. | G01/U01; CANDIDATE | Each supported host/adapter | Versioned contract tests prove host integration without domain changes; unsupported host is explicit. | NOT_VERIFIED |
| V32-03-CONTRACT-MODEL | §03, L12 | Keep ModelProvider inference separate from agent execution. | G01/U07/U08; CANDIDATE | Each provider/model route | Contract tests prove inference route cannot acquire shell/agent execution authority implicitly. | NOT_VERIFIED |
| V32-03-CONTRACT-RUNTIME | §03, L12 | Define AgentRuntime execution contract independently from provider inference. | G01/U06; CANDIDATE | Each executable runtime/profile | Real runtime evidence for announced profile plus invalid/unavailable capability negatives. | NOT_VERIFIED |
| V32-03-CONTRACT-ORCHESTRATOR | §03, L12 | Define Orchestrator responsibility for DAG and policy. | G01/G05/U03/U04; CANDIDATE | All mission modes | Contract and state tests show one authorized owner and policy enforcement through dispatch. | NOT_VERIFIED |
| V32-03-CONTRACT-JOB-SESSION | §03, L12 | Define JobStore and SessionStore as distinct persistence contracts. | G01/G03/G04/U05/U11; CANDIDATE | Each advertised storage backend | Separate conformance/migration/restart tests for durable job state and session/checkpoint state. | NOT_VERIFIED |
| V32-03-CONTRACT-BROKERS | §03, L12 | Define WorkspaceBroker and CredentialBroker authorization boundaries. | G01/G02/G08/U09/U10; CANDIDATE | Each execution profile and platform | Negative tests deny unauthorized workspace and credential access before side effect; credentials are not copied into task payloads. | NOT_VERIFIED |
| V32-03-CONTRACT-BUDGET | §03, L12 | Define BudgetLedger and its relation to dispatch/results. | G01/G05/U07/U08; CANDIDATE | Every cost-bearing route | Concurrent reservation/settlement tests; unknown cost remains unknown and policy fails closed where spend is disallowed. | NOT_VERIFIED |
| V32-03-CONTRACT-ARTIFACT-AUDIT | §03, L12 | Define ArtifactStore and AuditSink separately, including ownership and redaction. | G01/G06/U05/U10; CANDIDATE | Each artifact/audit backend | Hash/ACL/owner verification and secret-redaction/authorized-read tests. | NOT_VERIFIED |
| V32-03-CONTRACT-VERSION-MIGRATION | §03, L12 | Preserve public interfaces or provide versioned migration. | G01/U01; CANDIDATE | Every public contract/client | Compatibility fixtures across supported versions and explicit breaking-change/migration evidence. | NOT_VERIFIED |
| V32-03-ENVELOPE-IDENTITY | §03, L12 | Propagate stable IDs and correlation across request, project, mission, task, job and attempt. | G01/U04/U11; CANDIDATE | Every mission execution | Schema validation and end-to-end propagation/retry tests; project identity is not treated as authentication. | NOT_VERIFIED |
| V32-03-ENVELOPE-AUTH-CONTEXT | §03, L12 | Bind principal, workspace_ref, base_sha and policy_ref to the authorized execution. | G02/G08/U09/U10; CANDIDATE | Any project access or write | Mismatch/tampering tests reject before execution; recorded base and policy match applied execution. | NOT_VERIFIED |
| V32-03-ENVELOPE-CONTROL | §03, L12 | Carry deadline, idempotency key, capabilities and budget without privilege expansion. | G01/G04/G05/U08/U11; CANDIDATE | Every dispatched task/attempt | Contract tests for expiry, idempotency conflict, capability denial, and budget propagation. | NOT_VERIFIED |
| V32-03-RESULT-EVIDENCE | §03, L12 | Return state, optional exit code, events, usage/cost including unknown, hashed artifacts, diff, tests and limitations. | G01/G06/G07/U05/U14; CANDIDATE | Each runtime result | Schema and runtime tests recompute hashes; unknown remains explicit; missing test/evidence limitation cannot appear as success. | NOT_VERIFIED |
| V32-03-ERROR-TAXONOMY | §03, L12 | Distinguish transport, authorization, configuration, execution, quota, cancellation and invalid-result errors. | G01/G04/G05/U01/U11; CANDIDATE | Every adapter and operation | Per-category fixtures assert retryability/effect certainty and prohibit invalid result from becoming success. | NOT_VERIFIED |
| V32-04-COMPATIBILITY-CELL | §04, L15 | Track support independently per host/runtime/OS/transport/operation rather than inheriting by brand. | G01/G09/U02; CANDIDATE | Every declared support combination | Matrix row names exact versions/platform and operation; unsupported/unverified combinations remain visibly distinct. | NOT_VERIFIED |
| V32-04-CAPABILITY-VERIFICATION | §04, L15 | Verify install/auth/inference/read-only/patch/tools/tests/stream/background/cancel/resume/import-export/cost per applicable cell. | G01/G09/U02/U07; CANDIDATE | Capability × applicable cell | Repeatable real test with command/version/SHA/result; fixtures are labelled fixture-only. | NOT_VERIFIED |
| V32-04-STATUS-SEMANTICS | §04, L15 | Preserve distinctions among VERIFIED_REAL, FIXTURE_ONLY, UNSUPPORTED, BLOCKED_EXTERNAL and NOT_IMPLEMENTED. | G01/G09/U02; CANDIDATE | Compatibility registry and UI/API | Schema/migration tests prevent promotion from fixture or missing evidence to real support; each status has evidence/rationale. | NOT_VERIFIED |
| V32-04-OFFICIAL-INTERFACE | §04, L15 | Use documented, authorized CLI/SDK/app-server interfaces; do not invent flags or bypass login/quota. | G02/G09/U02/U07; CANDIDATE | Each external CLI/provider adapter | Pinned official docs/version audit plus negative checks for cookie extraction, unauthorized login automation and quota bypass. | NOT_VERIFIED |
| V32-05-CANONICAL-SURFACES | §05, L18 | Preserve canonical MCP operations and DZ23 CLI; expose host-native plugins/skills/commands only where supported. | G01/U03/U12; CANDIDATE | Each supported host surface | Client conformance and per-host capability map; proposed slash names are not universal syntax obligations. | NOT_VERIFIED |
| V32-05-SETUP-LIFECYCLE | §05, L18 | Setup/doctor detects real version/install/auth state without secrets and supports reversible idempotent setup/update/uninstall/rollback. | G09/U12/U22; CANDIDATE | Each supported host/OS | Clean install, repeat setup, upgrade, rollback and uninstall tests preserve existing configuration; no secret in output. | NOT_VERIFIED |
| V32-05-NATURAL-EXPLICIT-DELEGATION | §05, L18 | Natural-language and explicit task selection resolve to authorized runtime/model/role/task/scope. | G05/U03/U06/U08; CANDIDATE | Each supported orchestration route | Runtime evidence records selected executor and policy; unavailable target fails clearly and does not silently reroute outside policy. | NOT_VERIFIED |
| V32-05-WAIT-BACKGROUND | §05, L18 | Keep wait and background as distinct interaction/lifecycle modes. | G04/U11; CANDIDATE | Daemon and non-daemon profiles separately | Close/reopen tests prove persistence only for an authorized daemon profile; stdio-only does not claim survival. | NOT_VERIFIED |
| V32-05-FRESH-RESUME | §05, L18 | Keep fresh mission and authorized resume/checkpoint as distinct operations. | G03/G04/U05/U11; CANDIDATE | Each supported session/job profile | Restart/replay tests reconcile uncertain effects and avoid duplicate work; native resume is not inferred from context handoff. | NOT_VERIFIED |
| V32-05-DEADLINE-POLICY | §05, L18 | Enforce requested deadline and policy as independent task fields. | G02/G04/G05/U08/U11; CANDIDATE | Each runtime profile | Expiry and policy-mismatch negative tests; timeout is not treated as proof that no external effect occurred. | NOT_VERIFIED |
| V32-05-REVIEW-RESCUE | §05, L18 | Provide read-only review by default; distinguish adversarial review and rescue patch flow. | G05/G07/G11/U16; CANDIDATE | Each reviewer/executor profile | Reviewer cannot write; adversarial evidence is separate; rescue patch is isolated, minimal, traceable and regression-tested. | NOT_VERIFIED |
| V32-05-TRANSFER-STATUS-RESULT | §05, L18 | Transfer via checkpoint and expose authorized status/result by stable ID. | G03/G04/G06/U04/U05/U11/U12; CANDIDATE | Cross-host only where supported | Restart/handoff tests preserve scope and lease; status reflects durable state/effect uncertainty and blocks cross-project reads. | NOT_VERIFIED |
| V32-05-CANCEL-PAUSE | §05, L18 | Distinguish cancellation, pause and resume transitions. | G04/U04/U11/U22; CANDIDATE | Each job/runtime profile | Idempotent transition tests prove no new dispatch after pause and do not report a live process as cancelled. | NOT_VERIFIED |
| V32-05-REVIEW-GATE | §05, L18 | Optional review gate defaults off, has bounded cycles/budget and cannot block completion indefinitely. | G05/G07/G11/U08; CANDIDATE | Profiles that enable review gates | Default/config/limit tests prove bounded termination and manual completion path; no numeric limit is inferred absent decision. | NOT_VERIFIED |

## Reconciliation rules and unresolved decisions

1. These 28 rows are candidate atoms, not an approved final count. Split further only where independent acceptance can differ; merge only with documented semantic equivalence and reviewer sign-off.
2. `CANDIDATE` means thematic destination only. It does not mean that a V4.1 matrix row covers the obligation.
3. Requirements are scoped by host/runtime/provider/OS/transport/profile only where the source capability or control changes across that combination. Do not create a Cartesian product without applicability evidence.
4. Keep mission-execution duties separate from product outcomes. In particular, setup commands, review delivery and successful execution are separate duties/capabilities where their acceptance differs.
5. Before freeze: review exact source wording; map each row to exact V4.1 atomic IDs or retain as V3.2 delta; reconcile historical V4.0 127-ID provenance; obtain required independent reviews; define applicability and evidence artifacts; then update the canonical matrix additively.

## Block result

- Candidate atoms recorded: 28.
- Mapped as canonically covered: 0.
- Remaining relation: all CANDIDATE; all NOT_VERIFIED.
- V4.1 matrix unchanged: 132 rows, 0 verified, zero frozen atomic links.
- G00 denominator: unresolved; official project percentage remains NOT_VERIFIED.
- External DeepSeek/Qwen review: pending; no provider call made and no no-cost bound established.

EVIDENCE: source text inspected directly at lines 11–18; crosswalk drafts inspected in this worktree. No product tests are used as semantic-equivalence proof.


