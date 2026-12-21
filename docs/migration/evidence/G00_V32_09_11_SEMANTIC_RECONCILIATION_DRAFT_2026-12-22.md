# G00 semantic reconciliation draft — V3.2 §§09–11 vs V4.1 matrix — 2026-12-22

Status: ANALYTICAL, NOT INDEPENDENTLY REVIEWED, NOT CANONICAL. `PARTIAL` denotes meaningful but incomplete acceptance overlap; `ABSENT` denotes no explicit V4.1 acceptance was found for that V3.2 obligation. Both are documentary classifications only. Runtime, implementation and evidence states remain `NOT_VERIFIED`. No matrix fields or states were changed.

## Evidence inspected

- V4.1 matrix SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`; exact acceptance, negative, profile and evidence fields inspected for each listed ID.
- V3.2 source SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`, lines 29–36; candidate ledgers and crosswalks for §§09–11.
- The canonical matrix remains 132 unique rows, all `NOT_VERIFIED`, with blank `ID atômico vinculado` fields. No coverage is promoted by this document.

## Candidate dispositions

| Candidate | V4.1 rows inspected | Relation | Existing overlap | Residual acceptance not covered |
|---|---|---|---|---|
| V32-09-PORTABLE-SESSION-STORE | G03, U05, U10, D02, D04 | PARTIAL | Local SQLite/filesystem, migration, portable context and project isolation. | Harness-neutral canonical schema plus remote concurrency proof and prohibition of unsupported network-filesystem WAL sharing. |
| V32-09-CHECKPOINT-CONTENT | U05, U15, U17, N04 | PARTIAL | Goal/decisions/budget/tasks/references/evidence and reconstruction. | Full checkpoint list (criteria, SHA, diff/files, tests, pending, permission) as a versioned required schema with round-trip. |
| V32-09-NATIVE-SESSION-HANDLE | U04, U05, D04 | ABSENT | Authority/context/session concepts overlap generally. | No exact acceptance for opaque runtime handle bound to principal/account/project with expiry/revocation; keep as residual. |
| V32-09-TRANSCRIPT-CONSENT | U05, U20, D04 | PARTIAL | Authorized context export, privacy, retention and transport/session separation. | Official transcript interface by host, explicit consent/scope, redaction and provenance. |
| V32-09-CONTEXT-ONLY-HANDOFF | U05, U17, D04 | PARTIAL | Portable context and continuity across sessions. | Explicit `HANDOFF_CONTEXT_ONLY` label and negative acceptance preventing a claim of native session/transcript continuity. |
| V32-09-CROSS-HOST-ROUNDTRIP | U04, U05, U02, U16, H08 | PARTIAL | Atomic ownership handoff, portable context and final interoperability scenario. | Each supported directed host pair/version/runtime, reverse path where supported, and no duplicate completed effect proof. |
| V32-09-UNTRUSTED-PRIVATE-CONTEXT | U05, U20, U21, N04, PLAN10-11 | PARTIAL | Project/secret rejection, privacy classification and untrusted-context injection testing. | Explicit exclusion of private thoughts and trust classification of transcript/output across every privileged decision input. |
| V32-10-OFFICIAL-CREDENTIAL-BROKER | G02, U07, U10, D05, N04 | PARTIAL | Server identity/auth, route auth and account/project isolation. | Opaque CredentialBroker reference, minimal environment and explicit prohibition on credential/token copying across runtimes/accounts/tenants. |
| V32-10-COST-QUOTA-TOKEN-UNKNOWN | G05, U08, D06, N06, PLAN10-07 | PARTIAL | Exposure reservations, route costs/quotas and evaluation budget separation. | One explicit schema distinguishes incremental cost, subscription quota, token usage, estimate and unknown with source/window/provenance. |
| V32-10-AUTHORIZED-CANDIDATE-ROUTING | G05, U07, U08, ROUTE-01 | PARTIAL | Safety-first eligibility and quality/latency/cost routing; complexity selection. | Explicit preference among authorized quota-available accounts and verified local/free candidates using observed quality/latency. |
| V32-10-NO-PAID-SPEND-DEFAULT | G05, U07, U08, D06, PLAN10-07 | PARTIAL | Exposure ceiling and unknown-cost/cost-limit handling. | Paid incremental spend zero by default until scoped authorization; missing required price/upper bound fail-closed. |
| V32-10-SHARED-BUDGET-LEDGER | G05, G04, U08, U11, PLAN10-07, PLAN10-08, N06 | PARTIAL | Concurrent reservations, durable retries and reviewers included in exposure. | Explicit shared ledger and atomic limits by user/project/mission/day/runtime, with restart and all retry/review paths composing under every cap. |
| V32-10-NO-QUOTA-EVASION | U07, U08, G05, D06 | PARTIAL | Provider route and quota fallback policy. | Explicit account rotation to evade rate limits/terms as a negative scenario, with adapter-level evidence. |
| V32-10-MODEL-EXECUTOR-FALLBACK | U06, U07, U08, G05, G07, ROUTE-01 | PARTIAL | Separate model/provider and agent authority; eligible routing/fallback. | Distinct fallback state/identity/permissions/budget for model swap versus executor runtime replacement, never silently degrade scope/security. |
| V32-10-EGRESS-CLASS-DESTINATION | U08, U10, U20, G02, N04 | PARTIAL | Data classes/policy and project privacy; prohibited fallback is denied. | Full class×provider/account/runtime/destination policy with re-evaluation on retry/fallback and unknown policy fail-closed. |
| V32-11-THREAT-MODEL-SURFACES | G02, G08, G09, U02, U10, U21 | PARTIAL | Identity, workspace, profiles and effect boundaries. | Threat model per named host/runtime/plugin/workspace/storage/provider with threat-control-test-residual linkage. |
| V32-11-SERVER-AUTH-ISOLATION | G02, U10, U20, PLAN10-04, PLAN10-05, D05 | PARTIAL | Server-side principal/project authorization and memory/cache/log/job isolation. | Account isolation across every listed API/DB/cache/job/artifact/log/credential path, including in-flight permission revocation cases. |
| V32-11-TRANSPORT-AUTH-PROTOCOL | G02, G09, U02, U07, D04, N10 | PARTIAL | Trusted-channel identity, remote compatibility and transport/session separation. | Chosen MCP revision/negotiation and local stdio trust boundary evidence; OAuth claims remain disallowed without flow proof. |
| V32-11-THREAT-NEGATIVE-TESTS | G02, G05, G08, G09, U09, U10, U13, U21, H11 | PARTIAL | Multiple named threats and profile-bound security homologation. | Per-surface tests still needed for DNS rebinding, supply chain and each applicable named threat; presence in a list is not a passed test. |
| V32-11-UNTRUSTED-INPUT-NO-PRIVILEGE | U09, U20, U21, N04, PLAN10-11 | PARTIAL | Skills cannot increase permission; untrusted context and prompt injection are explicit. | Extend negative checks to files/messages/tool outputs/repository instructions at every privileged decision and permission-revocation boundary. |
| V32-11-APPROVAL-GATES | G02, G08, G11, U09, U17, U21 | PARTIAL | Server-side action authorization and gates for integration/effects. | Complete enumerated gates for publish/production/spend/destruction/secrets/sensitive-egress/privilege and proof native protections are not weakened. |
| V32-11-REDACTION-CRYPTO-RETENTION | G02, G03, G06, U10, U13, U15, U20, D09, PLAN10-13 | PARTIAL | Redaction, retention/export/delete, restore, secure diagnostics and audit reconstruction. | Encryption scope/keys where applicable and per-store backup/restore/delete/audit integrity; telemetry schema alone does not prove immutability. |

## Summary and decision boundary

- Candidates reviewed: 22; `PARTIAL`: 21; `ABSENT`: 1; `CONFIRMED`: 0.
- `ABSENT` is the native opaque session handle requirement; general session/context rows are not equivalent.
- All implementation/evidence states remain `NOT_VERIFIED`. No canonical link, profile status or matrix row was promoted.
- This internal document is not the required DeepSeek/Qwen review. Independent semantic review and current provider cost verification remain pending.

EVIDENCE: inspected the full matrix acceptance/negative/profile/evidence fields named above at the exact matrix SHA and the source/crosswalk texts. No provider/runtime calls or functional tests are claimed.
