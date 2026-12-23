# G00 review — V3.2 native-session candidate — 2026-12-23

## Frozen inputs inspected

- Candidate draft: `docs/migration/evidence/G00_V32_09_11_SEMANTIC_RECONCILIATION_DRAFT_2026-12-22.md`, current-worktree SHA-256 `05255F08207EC51CD68CCB009483894E24A5988D76F7F7B38F7CEA37A2FBF902`.
- Integrated V3.2 normative source: `integrations/agents-runtime/docs/DZ23_ADENDO_V3.2_UNIVERSAL_AGENT_DELEGATION.txt`, SHA-256 `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`.
- V4.1 matrix at `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.

## Independent classification

**Classification: PARTIAL across U04/U05/D04.** The main V3.2 obligation is absent from explicit acceptance: an opaque native-session reference bound to principal, account, and project. D04 has a limited overlap for session expiry and cross-channel resume; U04/U05 relate thematically to authority and project context but do not specify native-session reference binding or resume/access validation.

| Row | Existing acceptance | Exact residual gap |
|---|---|---|
| U04 — Authority and transfer | Atomic ownership transfer with a new epoch and reconciliation; reject writes from the old owner. | Bind native session reference to principal, account and project, and revalidate before resume/access. |
| U05 — Portable context | Export/restore goal, decisions, budget, tasks, references and proofs; reject another project's context, secrets and incompatible format. | Native-session reference and native resume/access scope are unspecified. |
| D04 — Remote transport, SSE, sessions and OAuth | Separate transport session from remote authority; reject resume via alternate channel after session expiry. | Only partial expiry overlap; no opaque reference binding or host validation is required. |

The candidate's original `ABSENT` relation should be revised to `PARTIAL` for the combined comparison. Keep the actual binding requirement as an explicit residual. Revocation controls and raw-reference redaction in the candidate are sensible additional acceptance clauses, but they go beyond the cited V3.2 sentence and matrix rows; label them as proposed additions rather than existing obligations.

## Proposed acceptance and proof

If G00 accepts an additive atomic requirement, scope it conditionally to host/runtime profiles that officially expose native session continuity. Require the reference to be bound to principal/account/project and validate before resume/access; unsupported hosts must use a separately labeled context-only handoff and must not claim native continuity.

Evidence must identify the real official host capability and version, prove positive bound use, reject principal/account/project mismatches and expired/revoked/unverifiable references, verify sanitized logs/prompts/exports, and report local versus remote profiles separately. Fixtures alone do not prove provider support.

## Reviewer and limitations

- Reviewer: independent available subagent, not involved in implementing this G00 candidate. Review was read-only and used no network or provider calls.
- The reviewer confirmed these input hashes and the three exact acceptance comparisons. No matrix ID or state was changed.
- This is a documentary semantic review only. It does not verify a native session API or product implementation, and does not close G00. DeepSeek/Qwen review remains pending.
