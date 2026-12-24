# G00 independent semantic reconciliation synthesis — 2026-12-22

## Decision

Three independent read-only reviews produced candidate decompositions for V3.2 §§03–16 and the separate CLI addendum. **No mapping or new requirement ID is approved by these reviews.** Their work is analysis input only. Canonical denominator and functional progress remain `NOT_VERIFIED`.

## Shared findings

- The V4.1 matrix is a 132-ID index with no atomic backlinks populated. The semantic crosswalk contains 144 candidate rows, all unlinked to G00. Neither count is a legitimate canonical denominator.
- Most proposed links are explicitly partial: the V4.1 IDs cover related subject matter while candidate acceptance criteria retain measurable residuals. A textual theme match is not equivalence.
- The V3.2→V4.1 crosswalk covers 144 candidate rows. The separate CLI addendum contributes seven additional candidate obligations (`CLI-ADD-01`…`CLI-ADD-07`) and refers to existing V4.1 matrix targets `CLI-01`…`CLI-05`. The CLI source bytes/hash remain `NOT_VERIFIED`; these candidate IDs do not establish source completeness.
- Three new section-scoped candidate ledgers now cover the crosswalk IDs one-to-one by set comparison: 50 IDs for §§03–07, 43 for §§08–12 and 51 for §§13–16, totaling all 144 crosswalk candidates, with zero missing or extra IDs in those partitions. The third draft also records the separate CLI-addendum obligations. This is structural coverage only; it does not validate semantic equivalence, source completeness, profiles, or behavior.
- The consolidated draft `G00_CANDIDATE_LEDGER_MASTER_UNIFIED_DRAFT_2026-12-22.md` contains 151 unique candidate IDs: the 144 V3.2 crosswalk candidates plus seven CLI-addendum candidates. Exact set comparison against the current crosswalk found 144/144 V32 IDs (zero missing, zero extra); the ledger contains seven unique CLI-ADD IDs. A structural check found zero duplicate IDs and zero malformed rows. This is not approval of semantic deduplication; aliases and overlaps still require review.
- The crosswalk CSV SHA-256 is `D468A97A716A73FE675312C4ACB3F803612741166170DF1094EDD41EF7AEB1B8`. A separate read-only reviewer independently compared all 144 V32 candidate IDs against the CSV and reported zero missing/extra, and checked all seven CLI-ADD IDs against the section ledger. It reviewed preliminary ledger hash `83ED426DAB9E7DBC9BEEBDAA15D35A22A924DDD1AA3A423A6D7BA281E8420E2E`; after that review, the unified draft received a spelling-only alias correction. Current unified ledger SHA-256: `69476C14BE738E7EF9011A32FAE565BD2663890483D826A5F322084FF82EA326`. The review remains structural/documentary, not semantic approval; the CLI source hash is still `NOT_VERIFIED`.
- The local V3.2 integrated-source file hash was independently confirmed as `AA9AD159E37E7386975ACDD4913264D5F21128EB8CC64D4F50162A7A67874C2F`. The V4.1 normative matrix at `pre/outputs` was independently confirmed as `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`. These hashes identify inspected files, not semantic or functional proof.
- Product behavior, per-profile applicability, test outcomes, source provenance and semantic completeness are unverified by these document-only reviews.
- The claimed 127 historical V4.0 IDs cannot be reproduced from the available source list. Keep this provenance gap explicit; do not reconstruct IDs from later matrices.

## Conflict discovered in proposed new IDs

Reviewers independently used provisional `REQ-000001` for different proposed obligations (including a contract-adapter residual, native session handle, and vertical end-to-end slice). Other provisional IDs also overlap across partitions. These placeholders therefore **must not be copied into the canonical register**. They demonstrate why new IDs must be allocated centrally only after all sections and aliases are reconciled. Do not infer that each proposed residual requires a new requirement: first test it against the full acceptance criteria of existing IDs and other candidate rows.

## Candidate ledger work still required

For each source obligation, independently verify the immutable source hash and exact clause; one or more proposed atomic requirements; exact existing ID(s) only when full acceptance is covered; the unrepresented residual; profile applicability; positive and negative tests; required evidence; aliases/duplicates; and separate reconciliation and functional states. The unified ledger is a structural consolidation only: it still needs whole-ledger independent completeness/semantic review, CLI source provenance, historical-source-gap closure, the three product inventories, and central duplicate/scope resolution. Assign new IDs only from one centrally checked sequence after that review. Preserve the original 132 V4.1 IDs.

The candidate ledger needs independent completeness review and a frozen source/worktree identity before it may define the denominator. Only after those checks should functional evidence be mapped and a percentage calculated.

## Independent review provenance

- Three separate read-only subagents reviewed disjoint sections: §§03–07; §§08–12; §§13–16 plus the CLI addendum. A fourth read-only review checked the unified ledger's ID sets and row structure against the CSV and section source; no reviewer approved semantic equivalence or functional behavior.
- No agent edited files, ran product tests, contacted a model provider, or approved semantic equivalence.
- Review outputs reported candidate-level proposed tests/evidence and residuals. A proposal may be incomplete and must be checked against the full normative text and existing G00 sources before adoption.
- Companion denominator audit: `G00_CANONICAL_DENOMINATOR_INDEPENDENT_REVIEW_2026-12-22.md`.

## Status and next action

- G00 reconciliation: `IN_PROGRESS / NOT_VERIFIED`.
- Official project progress: `NOT_VERIFIED`.
- Raw diagnostic only: V4.1 matrix 0/132 index rows marked verified; not a project percentage.
- ETA: `NOT_VERIFIED`.
- Next action: complete an independent whole-ledger review, verify candidate clauses against frozen source documents and full V4.1 acceptance/profile cells, and resolve the separate CLI-source provenance gap. Keep independent implementation/test work moving while G00 remains open.
