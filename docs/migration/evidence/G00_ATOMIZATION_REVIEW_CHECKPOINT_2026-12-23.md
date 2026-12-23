# G00 atomization review checkpoint — 2026-12-23

## State

- Gate: **G00 remains open**.
- Official V4.1 progress: **NOT_VERIFIED**. The canonical matrix has 132 index rows, currently all `NOT_VERIFIED`, and no approved atomic backlinks. Its row count is not an approved semantic denominator.
- ETA: **NOT_VERIFIED**; remaining work has not been bounded by an approved denominator.
- Worktree branch before this checkpoint: `codex/v41-parallax-integration`.
- HEAD before this checkpoint: `271fbfb18654bbddd95a7d05df404313a165234d`.
- The external canonical matrix is `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`, SHA-256 `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Branch commit `ee53529bec2671c1d7c8e751f5edfccf4b2827a6` passed Parallax CI run `51414913986` (all four jobs: desktop, Windows runtime, provider bridge, integration/runtime gate). A later docs-only correction is being prepared and will trigger its own CI.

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

`G00_PLAN10_CRITERIA_TO_V41_CROSSWALK_DRAFT_2026-12-23.md` current SHA-256: `4BD5B2A59E7BC854DD2DE322EB7C1FF4ADDFF5C2850958D51D26DA890698EE87`.

The draft records 18 rows (`PLAN10-01`–`PLAN10-18`), all `NOT_VERIFIED`; direct checks confirm 18 unique rows and clean `git diff --check`. Its listed acceptance probes are future verification proposals, not executed test evidence.

Independent read-only review completed after drafting:

- Source quotation and line checks: **CONFIRMED** for all 18 numbered acceptance items at source lines 1018–1035. They are one numbered list under the Plan's 10/10 acceptance matrix.
- Crosswalk verdict: **PARTIAL** as a traceability/gap map; not implementation evidence, atomic approval, or denominator evidence.
- Candidate mappings remain draft-only; candidate records are not canonical atomic links. The first review correctly warned that `ABSENT` labels lacked a demonstrated exhaustive search.
- The proposed probes are appropriately useful when read as future tests, but details such as restart paths, malformed contracts, all log sinks, corrupt backups, holdout leakage and matching all artifact hashes are not literal requirements of the cited one-line criteria. Keep literal source obligations separate from test design.
- The first crosswalk draft's `ABSENT` labels for PLAN10-03, 12, 15 and 16 were removed after relevant draft-ledger records were found. They are now `PARTIAL`; PLAN10-12 still has a precise command-policy gap. No `ABSENT` claim is currently used to assert global absence.
- Candidate records now listed for PLAN10-01/03/12/14/15/16/17/18 have been checked directly in the draft ledger. A second reviewer independently confirmed the added records associated with PLAN10-03/12/15/16 and then rechecked PLAN10-01/14/17/18; no corrections were found. The reviewer confirmed that the aggregate `PARTIAL` labels remain cautious because textual overlap is not canonical coverage or functional verification. All candidate rows remain `NOT_VERIFIED` and `NOT_LINKED_G00`.
- A follow-up local parse of the semicolon-delimited V3.2/V4.1 **draft** candidate ledger found records for Plan10 03, 12, 14, 15, 16, 17 and 18, and additional candidates for 01. The earlier `ABSENT` labels for 03, 12, 15 and 16 were incorrect; they are now `PARTIAL`. Candidate-ledger records are draft relations only (`PARTIAL` or `TEXTUALLY_COVERED`), with functional state `NOT_VERIFIED` and canonical links `NOT_LINKED_G00`; they do not prove canonical mapping or implementation. Candidate-search completeness and some `V31:P:G00:*`/index leads remain unverified.
- The canonical matrix file at its external V4.1 path was read directly for G08/H13/H15/G10/U14/H16/U24. Each has `Estado V4=NOT_VERIFIED`, empty `ID atômico vinculado`, and `Vínculo atômico=PENDENTE_G00`. This is direct status evidence for those rows, not semantic approval of any candidate mapping.
- A second read-only reviewer independently rechecked crosswalk hash `4BD5B2A5…0698EE87` and ledger hash `D468A97A…B1B8`, confirmed candidate IDs/locators/states for rows 01/03/12/14/15/16/17/18, and found no correction. The review explicitly limited its confirmation to draft-ledger presence/transcription and cautious overlap labels, not canonical status, implementation, or search completeness.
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
