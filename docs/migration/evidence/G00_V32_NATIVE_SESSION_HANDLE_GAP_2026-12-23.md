# G00 — V3.2 native session handle gap adjudication

Date: 2026-12-23
Status: `PARTIAL`; this note records a source-to-matrix gap and a proposed atomic row. It does not change the external V4.1 matrix or claim implementation.

## Frozen inputs

| Input | Revision / SHA-256 | Evidence |
|---|---|---|
| DZ23 source worktree | `codex/goal-v3.1-g03` at `2a2c8085b7e41a52154f54d48647158780845191` | Read-only checkout; no source files changed. |
| `docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt` | SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F` | §09, physical line 30 (heading at line 29). |
| `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv` | SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704` | 132 data rows, 132 unique IDs, 36 columns; source freeze `G00_SOURCE_REF_FREEZE_2026-12-23.md`. This file is outside the Parallax checkout and was read without modification. |
| V3.2 §09 source crosswalk | same source worktree SHA above | `docs/G00_V32_CLAUSE09_SESSIONS_HANDOFF_CROSSWALK_DRAFT.md`, line 17. |

## Source obligation

V3.2 §09 says: “Sessão nativa do runtime é referência opaca e vinculada ao principal/conta/projeto.” The same clause requires context-only labeling when native import is unavailable and forbids simulating full session continuity. Expiry and revocation are **not literal words in this sentence**. The V3.2 source crosswalk identifies expiry, revocation, and segregated storage as lifecycle/security details that remain unproven and proposes tests for them (`G00_V32_CLAUSE09_SESSIONS_HANDOFF_CROSSWALK_DRAFT.md:17,23`). In this note, those controls are explicit design additions to make the approved obligation safe and testable, not a quotation or claim that V3.2 specifies their exact mechanism.

## Candidate mappings adjudicated

| Proposed V4.1 ID | Exact current acceptance (matrix) | Relation to V3.2 handle obligation | Decision |
|---|---|---|---|
| `U04` | Transfer ownership atomically with a new epoch and reconciliation; reject writes by old owner. | **DEPENDENCY at most.** Fencing can protect an active owner but does not issue, bind, expire, or revoke an opaque host session handle. | Not coverage. |
| `U05` | Export and restore objective, decisions, budget, tasks, references, and evidence; deny cross-project/secret/incompatible context. | **THEMATIC / PARTIAL relationship.** Portable checkpoint state is distinct from the host’s native session reference. | Not coverage. |
| `D04` | Separate transport session from remote authority; allow reconnect after session expiry by alternate channel. | **THEME / adjacent control.** Transport reconnection does not prove native runtime handle scope or lifecycle. | Not coverage. |

The current V4.1 matrix contains no exact acceptance for opaque native handle binding to principal/account/project plus expiry and revocation. All three rows remain `NOT_VERIFIED`; their backlink fields are empty. The existing candidate ledger’s `ABSENT` classification for `V32-09-NATIVE-SESSION-HANDLE` is therefore supported as a statement about demonstrated V4.1 coverage, not as proof that the product implementation lacks all related code.

## Existing related implementation, checked separately

The integrated runtime has a related ACP protocol capability: `integrations/agents-runtime/src/acp-session.js:231-253` accepts a bounded session ID only when the remote agent advertises `session/load`, then requests that session on the current ACP peer. `test/acp-session.test.js` includes positive and negative capability/opaque-string cases; `node --test test/acp-session.test.js` completed **PASS 37/37** on this checkout. This proves the focused local ACP load contract, not account/principal/project binding, expiry or revocation of a host-native handle. The `AcpSession` method itself has no arguments or checks for those identity/lifecycle fields. Treat this as **PARTIAL related implementation**, not proof that the V3.2 obligation is covered. The fixture-based ACP test does not prove a real host’s session persistence or lifecycle.

## Proposed atomic requirement for G00 disposition

**Proposed title:** Native session handle scope and lifecycle.

**Proposed acceptance:** For each host/runtime that officially exposes native session handles, Parallax stores and uses only an opaque handle returned by that official interface, bound to the authorized principal, account, project, host, and runtime. As proposed lifecycle safeguards, it rejects expired, revoked, mismatched, or unsupported handles; it does not transfer credentials or infer native continuity from a portable checkpoint. Hosts without a supported native handle must expose `HANDOFF_CONTEXT_ONLY` and must not claim native session continuity.

**Proposed negative cases:** cross-principal, cross-account, cross-project, cross-host/runtime, expired, revoked, malformed, and unavailable native handle; all fail closed without exposing the handle in logs, artifacts, UI diagnostics, or checkpoints.

**Evidence and tests required:** official host capability/version evidence; lifecycle and authorization tests for every supported host/runtime; negative scope/expiry/revocation tests; secret/log scan; restart and persistence tests; UI/API proof of the context-only fallback. Fixtures alone cannot establish a supported host integration.

**Dependencies:** official host APIs and terms permitting handle use; principal/account/project identity binding; secure storage and deletion; host-specific adapters; audit events; schema/migration and backup behavior.

**Disposition:** recommend a new atomic matrix row because the V3.2 source clause is explicit and no existing V4.1 acceptance is equivalent. Preserve all 132 existing IDs and criteria. The owner’s approved GOAL requires V3.2 incorporation, but the external canonical matrix has not yet received an ID or the proposed acceptance above; do not include this candidate in any denominator until that canonical reconciliation is committed and independently reviewed.

## Verification state

- Source clause/hash: **PASS** (local source checkout, read only).
- Candidate-to-matrix distinction: **PARTIAL** (static semantic adjudication; V4.1 requirements remain unverified).
- Related ACP load implementation: **PARTIAL** (static contract plus local fixture test; identity binding and lifecycle are not demonstrated).
- Proposed requirement implementation: **NOT_VERIFIED**.
- Host capability evidence and real host lifecycle tests: **NOT_VERIFIED**.
- G00 atomic denominator and overall project percentage: **NOT_VERIFIED**.
- DeepSeek/Qwen reviews of this gap: **PENDING**; no provider was called.
