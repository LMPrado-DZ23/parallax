# G00 atomization review checkpoint — 2026-12-23

## State

- Gate: **G00 remains open**.
- Official V4.1 progress: **NOT_VERIFIED**. The canonical matrix has 132 index rows, currently all `NOT_VERIFIED`, and no approved atomic backlinks. Its row count is not an approved semantic denominator.
- ETA: **NOT_VERIFIED**; remaining work has not been bounded by an approved denominator.
- Worktree branch before this checkpoint: `codex/v41-parallax-integration`.
- HEAD before this checkpoint: `271fbfb18654bbddd95a7d05df404313a165234d`.
- The external canonical matrix is `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.

## Source-parity evidence

- `node integrations/agents-runtime/scripts/verify-g00-atomization-parity.mjs 'C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs'` — **PASS**: 823 source IDs, missing 0, unexpected 0, recommendation mismatches 0, four schemas, 86 remaining candidates; independent-audit file hash verified. This is structural parity only, not semantic approval.
- `npm run check:goal-sources --prefix integrations/agents-runtime` — **PASS**: checked 3 source snapshots, mismatches 0.
- V3.2 source snapshot and integrated copy SHA-256 both `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`.
- The separate user-provided CLI addendum is present at the recorded attachment path and has SHA-256 `988F5CEF100E1BE5F871C2821D27729D04F023AFAB58333F5FF16DE3D31BAF9D`. Its relationship to V3.2 remains a separate line-by-line reconciliation task.

## New documentary drafts

### V3.2 §05 candidate decomposition

`G00_ATOMIC_DECOMPOSITION_V32_SECTION05_DRAFT_2026-12-23.md` SHA-256: `A4164057BCDF0E35B61FF70AEC644DF6F31A1F575278030354E942FEF18AC3C5`.

Independent read-only review: **PARTIAL; not usable as semantic-denominator evidence**. The source quotation at V3.2 line 18 was confirmed. The draft is useful for exploration, but some units over-split one promise, some security/lifecycle negative tests are interpretations rather than literal §05 requirements, and candidate-to-candidate relations need line-specific justification. Keep all 52 labels temporary; do not promote or merge them into canonical IDs. The source's conditional host-support rule also needs an explicit cross-cutting treatment. All proposed evidence remains `NOT_RUN`.

### Plan V3.1 §10 criterion crosswalk

`G00_PLAN10_CRITERIA_TO_V41_CROSSWALK_DRAFT_2026-12-23.md` SHA-256 after audit-driven wording correction and draft-ledger spot-check: `DEED29723C323BEA9F2138D8049B0CCC8193D777A65C72650F75BFB92F06AA22`.

The draft records 18 rows (`PLAN10-01`–`PLAN10-18`), all `NOT_VERIFIED`; the author reports 18 unique rows and clean `git diff --check`. Independent verification of its source quotations, line references and mapping quality is pending. Its listed acceptance probes are future verification proposals, not executed test evidence.

Independent read-only review completed after drafting:

- Source quotation and line checks: **CONFIRMED** for all 18 numbered acceptance items at source lines 1018–1035. They are one numbered list under the Plan's 10/10 acceptance matrix.
- Crosswalk verdict: **PARTIAL** as a traceability/gap map; not implementation evidence, atomic approval, or denominator evidence.
- Candidate mappings and absence claims remain unverified because cited candidate text was not fully compared. Treat `ABSENT` as “none located in the documented search,” not proof none exists in V4.1.
- The proposed probes are appropriately useful when read as future tests, but details such as restart paths, malformed contracts, all log sinks, corrupt backups, holdout leakage and matching all artifact hashes are not literal requirements of the cited one-line criteria. Keep literal source obligations separate from test design.
- Rows PLAN10-03, 12, 15 and 16 are the rows labeled `ABSENT`; PLAN10-14 is `RELATED_ONLY` and must not be described as absent. The draft's additive-scope list preserves that set, but this distinction must stay explicit in future summaries.
- Following the review, the section title and wording were narrowed from “scope required” to potential additive scope based only on the documented search; it now explicitly says the search does not prove absence across V4.1 materials.
- A follow-up local parse of the semicolon-delimited V3.2/V4.1 **draft** candidate ledger verified the existence and exact recorded fields for the 11 V32 candidate IDs cited for PLAN10 rows 04–13. Their ledger states are `PARTIAL`, `NOT_VERIFIED`, and `NOT_LINKED_G00`; this confirms draft-ledger records only, not canonical mapping. The spot-check and its input hash are captured in the updated crosswalk. Candidate-search completeness and the other `V31:P:G00:*`/index leads remain unverified.
- No source row was verified as implemented.

## Other independent G00 findings

- Audits of V3.2 §§03–07 and §§08–12 found broad section-level candidates without sufficient per-clause outcome/field comparison. Positive/negative checks are proposals until executed; aliases must not merge by wording alone.
- Audit of §§13–16 and the separate CLI addendum found possible overlaps requiring review; no complete line-by-line reconciliation was established. The CLI source's presence and SHA were subsequently verified, correcting the audit's initial stale assumption that its bytes were unavailable.
- Plan §10's existing crosswalk was incomplete for its 18 acceptance criteria. The new draft is additive and does not approve IDs or change the canonical matrix.
- A previous independent code review's `mission_resume` allowlist concern was reproduced against current source and tests; `npx --no-install vitest run src/main/dz23-mcp-runtime-bridge.test.ts` passed 17/17. It was a false positive and did not justify a code change.

## Decision and next actions

1. Keep G00 open and preserve the canonical matrix unchanged.
2. Independently compare full candidate semantics across the entire source/ledger set for all Plan §10 rows; the recent spot-check confirms the 11 V32 draft records only, not equivalence or search completeness.
3. Reconcile literal obligations, necessary interpretations, and proposed tests as separate categories. Do not let test ideas silently enlarge the denominator.
4. Continue the remaining source clauses and CLI addendum with exact source line/hash references and independent review.
5. Only propose atomic backlinks after source reconciliation, candidate relation analysis, applicability/profile treatment, and independent approval. Then rerun parity and source-integrity checks before any matrix update.

No product code, source requirement, GOAL, Plan or canonical matrix was changed by this checkpoint.
