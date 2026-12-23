# G00 atomization review checkpoint — 2026-12-23

## State

- Gate: **G00 remains open**.
- Official V4.1 progress: **NOT_VERIFIED**. The canonical matrix has 132 index rows, all `NOT_VERIFIED`. `ID atômico vinculado` is empty in all 132 rows; `Vínculo atômico` is `PENDENTE_G00` in 128 and references `A01 / H14` in four DEST rows. The latter references have not been validated as canonical atomic mappings. The row count is not an approved semantic denominator.
- ETA: **NOT_VERIFIED**; remaining work has not been bounded by an approved denominator.
- Worktree branch before this checkpoint: `codex/v41-parallax-integration`.
- HEAD before this checkpoint: `271fbfb18654bbddd95a7d05df404313a165234d`.
- The external canonical matrix is `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`. After the H14 evidence-index synchronization recorded below, its SHA-256 is `3A09D22E5758BFC5B172F7A725F8632489558D9C09EBEF7B29F5C22E9D030124`.
- Prior branch commit `ee53529bec2671c1d7c8e751f5edfccf4b2827a6` passed Parallax CI run `51414913986` (all four jobs). Current branch head at this checkpoint, `9c4a7bb5a318c7c709d9d281c7ac8e0717c55b0d`, also passed CI run `51417221144`: Desktop, Agents runtime, Provider bridge, and Windows Job Object jobs all `success`.
- Shared memory vault check: `Test-Path D:\IA-Workspace\Memoria-Compartilhada` returned `False`; `INDICE.md`, `PROTOCOLO.md`, `AGENTES.md`, project README/state and decisions could not be read. No memory sync or external write was attempted. This remains unavailable, not a project-completion blocker.
- RTK guide was read from `C:\Users\lmpra\.codex\RTK.md`; `rtk --version` returned `rtk 1.3.0` with exit code 0. Tool is available for future command-output condensation.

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

`G00_PLAN10_CRITERIA_TO_V41_CROSSWALK_DRAFT_2026-12-23.md` current SHA-256: `BC456F110A9740FB02F817DD6BB4527338B06716732D1B81CCD422405439AB08`.

The draft records 18 rows (`PLAN10-01`–`PLAN10-18`), all `NOT_VERIFIED`; direct checks confirm 18 unique rows and clean `git diff --check`. Its listed acceptance probes are future verification proposals, not executed test evidence.

Independent read-only review completed after drafting:

- Source quotation and line checks: **CONFIRMED** for all 18 numbered acceptance items at source lines 1018–1035. They are one numbered list under the Plan's 10/10 acceptance matrix.
- Crosswalk verdict: **PARTIAL** as a traceability/gap map; not implementation evidence, atomic approval, or denominator evidence.
- Candidate mappings remain draft-only; candidate records are not canonical atomic links. The first review correctly warned that `ABSENT` labels lacked a demonstrated exhaustive search.
- The proposed probes are appropriately useful when read as future tests, but details such as restart paths, malformed contracts, all log sinks, corrupt backups, holdout leakage and matching all artifact hashes are not literal requirements of the cited one-line criteria. Keep literal source obligations separate from test design.
- The first crosswalk draft's `ABSENT` labels for PLAN10-03, 12, 15 and 16 were removed after relevant draft-ledger records were found. They are now `PARTIAL`; PLAN10-12 still has a precise command-policy gap. PLAN10-10 is also `PARTIAL`: a recursion-cycle candidate has budget/escalation-limit themes, while the specific cost/time/attempt cap combination remains missing from its draft acceptance. No `ABSENT` claim is currently used to assert global absence.
- PLAN10-02 is now `UNASSESSED`: its `V31:P:G00:08` lead is in a separate V3.1 atomization draft (`UNKNOWN`, `CANDIDATE_NEEDS_REVIEW`, `DISTINCT_REQUIREMENT`), not the V32 semantic ledger. One auditor initially reported `V32-07-RECURSION-CYCLE` absent; a targeted lookup found one record and its source locator, and that reviewer confirmed the initial result was a false negative. The `PARTIAL` relation is appropriate as a draft overlap only; no semantic mapping is approved.
- Candidate records now listed for PLAN10-01/03/12/14/15/16/17/18 have been checked directly in the draft ledger. A second reviewer independently confirmed the added records associated with PLAN10-03/12/15/16 and then rechecked PLAN10-01/14/17/18; no corrections were found. The reviewer confirmed that the aggregate `PARTIAL` labels remain cautious because textual overlap is not canonical coverage or functional verification. All candidate rows remain `NOT_VERIFIED` and `NOT_LINKED_G00`.
- A follow-up local parse of the semicolon-delimited V3.2/V4.1 **draft** candidate ledger found records for Plan10 03, 10, 12, 14, 15, 16, 17 and 18, and additional candidates for 01. The earlier `ABSENT` labels for 03, 12, 15 and 16 were incorrect; they are now `PARTIAL`. Candidate-ledger records are draft relations only (`PARTIAL` or `TEXTUALLY_COVERED`), with functional state `NOT_VERIFIED` and canonical links `NOT_LINKED_G00`; they do not prove canonical mapping or implementation. Candidate-search completeness and some `V31:P:G00:*`/index leads remain unverified.
- Static cross-reference validation: parsed the Plan10 draft's cited `V32-*` IDs against the semicolon-delimited ledger, then checked each ledger `source_locator` file/line contains the same ID. **27 cited IDs; 27 exact source-line checks; 0 failures.** This proves candidate record presence/citation consistency only; it does not validate each semantic relation or acceptance as canonical.
- The canonical matrix file at its external V4.1 path was read directly for G08/H13/H15/G10/U14/H16/U24. Each has `Estado V4=NOT_VERIFIED`, empty `ID atômico vinculado`, and `Vínculo atômico=PENDENTE_G00`. This is direct status evidence for those rows, not semantic approval of any candidate mapping.
- A second read-only reviewer independently rechecked crosswalk/ledger candidate rows for PLAN10 01/03/12/14/15/16/17/18, then confirmed PLAN10-02's `UNASSESSED` treatment and the corrected PLAN10-10 candidate record. Another auditor reported rows 04–09/11/13 as a partial review and listed exact overlaps/residuals, but did not complete a full search over the source files. No canonical status, implementation, or exhaustive candidate-search completeness is claimed.
- A final independent review of the 18-row Plan10 crosswalk confirmed all quoted Plan lines, judged the current `PARTIAL`/`UNASSESSED` distinctions cautious, and found the crosswalk useful only as a draft map. It did not verify the full external matrix or approve atomicity. It initially failed to locate `V32-07-RECURSION-CYCLE`; a second reviewer and direct exact CSV/source-line check confirmed that record, and the first reviewer acknowledged its result was a false negative. The final review also confirmed that candidate-related test probes are proposals rather than literal source wording or executed tests.
- No source row was verified as implemented.

## Other independent G00 findings

- Audits of V3.2 §§03–07 and §§08–12 found broad section-level candidates without sufficient per-clause outcome/field comparison. Positive/negative checks are proposals until executed; aliases must not merge by wording alone.
- Audits of §§13–16 and the separate CLI addendum found possible overlaps requiring review. A later independent review inspected the existing `G00_V31_CLI_ADDENDUM_RECONCILIATION_2026-12-22.md` and confirmed individual textual crosswalks for CLI-01…CLI-05. This corrects the earlier report that no CLI crosswalk existed. The document is still analytical only: all five matrix rows remain `NOT_VERIFIED`, their atomic backlink cells are empty, and no functional execution or canonical mapping is proved. Treat the crosswalk verdict as `PARTIAL`; its own SHA-256 is `93DE07C00290584D300C62A5F44A6E76ED1F5CC559E717C07F16EB9BA20542EF`.
- Plan §10's existing crosswalk was incomplete for its 18 acceptance criteria. The new draft is additive and does not approve IDs or change the canonical matrix.
- A previous independent code review's `mission_resume` allowlist concern was reproduced against current source and tests; `npx --no-install vitest run src/main/dz23-mcp-runtime-bridge.test.ts` passed 17/17. It was a false positive and did not justify a code change.

## Decision and next actions

1. Keep G00 open and preserve the canonical matrix unchanged.
2. Independently compare full candidate semantics across the entire source/ledger set for all Plan §10 rows; the recent spot-check confirms the 11 V32 draft records only, not equivalence or search completeness.
3. Reconcile literal obligations, necessary interpretations, and proposed tests as separate categories. Do not let test ideas silently enlarge the denominator.
4. Continue the remaining source clauses with exact source line/hash references and independent review; keep the CLI crosswalk as a draft and resolve its remaining execution and atomic-link evidence.
5. Only propose atomic backlinks after source reconciliation, candidate relation analysis, applicability/profile treatment, and independent approval. Then rerun parity and source-integrity checks before any matrix update.

At the original checkpoint, no product code, source requirement, GOAL, Plan or canonical matrix was changed. The later evidence-index-only matrix synchronization is recorded below.

## Verification after commit `43059f2`

- GitHub Actions run `51421965894` for `43059f2ca9d404a406eb269a9c19cd1112cefd7c` completed with **success** in all four jobs: Desktop application, Provider bridge, Agents runtime, and Agents runtime (Windows Job Object). The Desktop job passed typecheck, lint, `npm test`, runtime bundle check, plugin bundle freshness, and web build. Both runtime jobs passed `check` and `test:gate`; the Windows job also built and checked the native Job Object addon.
- Local provider bridge rerun with a dedicated pytest temp root: `python -m pytest -q --disable-warnings --basetemp=C:\Users\lmpra\AppData\Local\Temp\parallax-pytest-43059f2-recheck` — **333 passed, 2 skipped**, exit code 0. The first concurrent run had passed test cases but failed in pytest teardown while cleaning the shared default `pytest-current` path (`WinError 5`); the isolated rerun passed.
- Three Parallax tests that had reported failures during concurrent local runs passed individually: `agent-runtime-host.test.ts` selected case 1/1; `dz23-mission-runtime-session.test.ts` selected `project_init` case 1/1; and selected uncertain-start-receipt case 1/1. No product code changed.
- Two agents-runtime cases that had reported failures during concurrent local runs also passed individually: filesystem `mission_start` idempotency/restart 1/1 and default two-node DAG concurrency 1/1. The broad local Parallax and runtime test processes were stopped after extended contention; their interrupted runs are **not** counted as full local-suite passes. The CI results above are the completed full-suite evidence for this SHA.
- This verification raises no V4.1 matrix status. G00 remains open; official functional progress and ETA remain `NOT_VERIFIED` because the canonical semantic denominator and atomic links are still unapproved.

## Canonical matrix synchronization and additional G00 checks — 2026-12-23

- Compared the external canonical matrix with the versioned checkout copy before editing: both had 132 rows, 132 unique IDs, and the same 36 columns. There was exactly one field difference: H14 `Registro de evidência`. The checkout copy already referenced `H14_RESPONSES_STREAMING_CHAT_UPSTREAM_2026-12-23.md`, added in code commit `e636c5b`; that evidence file exists locally (SHA-256 `C6519347489D69671712A18D969AFA323BC7CE652612611BA426A9F1E2635725`).
- Synchronized that single evidence-index cell in the external canonical matrix. Canonical and checkout matrices now have identical parsed records (`row_count=132`, `record_field_differences=0`) and identical SHA-256 `3A09D22E5758BFC5B172F7A725F8632489558D9C09EBEF7B29F5C22E9D030124`. No criteria, IDs, atomic links, or states changed; all 132 remain `NOT_VERIFIED`.
- Re-ran `node integrations/agents-runtime/scripts/verify-g00-atomization-parity.mjs 'C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs'` — PASS, exit 0: `source_ids=823`, `missing=0`, `unexpected=0`, `recommendation_mismatches=0`, `schemas=4`, `remaining_candidates=86`, `independent_audit_candidates=271`, `independent_sha256=verified`. This establishes structural parity only, not semantic approval.
- Re-ran `npm run check:goal-sources --prefix integrations/agents-runtime` — PASS, exit 0: 3 source snapshots checked, 0 mismatches.
- Re-ran `node --test test/acp-session.test.js` from `integrations/agents-runtime` — PASS, 37/37. The focused suite proves the ACP peer's advertised `session/load` and bounded opaque string handling. It does not prove binding to principal/account/project for a host-native session handle, nor real host persistence. V3.2 session-handle coverage therefore remains a draft `PARTIAL` relation with an explicit residual; the older candidate-ledger `ABSENT` label describes the uncovered core but conflicts with the later combined relation. No canonical link is approved.
- A read-only §03–§07 audit confirmed its exact file access but could not complete obligation-level mapping because of output truncation and has no verdict. A separate §13–§16/CLI audit confirmed the existing per-ID CLI crosswalk and its functional limits; this corrects the earlier stale claim that the crosswalk was absent. Neither audit promoted matrix links.
