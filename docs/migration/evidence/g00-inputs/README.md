# Frozen G00 atomization inputs

This directory preserves the existing G00 atomization drafts and their read-only audit JSON outputs. It is an input archive for reconciliation, **not an approved requirement ledger**.

## Provenance

- Drafts and V3.2 clause crosswalks were copied from the read-only DZ23 worktree `codex/goal-v3.1-g03` at `2a2c8085b7e41a52154f54d48647158780845191`.
- Independent audit JSON reports were copied from `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs`. Their exact current hashes are in `SHA256SUMS.txt`; the JSON does not claim each item is independently required or implemented.
- `SHA256SUMS.txt` covers every other file in this directory, with source bytes preserved.

## Recorded candidate counts

| Input audit | Records examined by that report | Reported recommendation counts | Status caveat |
|---|---:|---|---|
| G00–G02 / U01–U06 | 124 | 38 `DISTINCT_REQUIREMENT`, 28 `CONSTRAINT`, 12 `CONDITIONAL`, 7 `AGGREGATE_GATE`, 37 `SUBCHECK`, 2 `NOT_VERIFIED` | Recommendations only; implementation `NOT_ASSESSED`, evidence `NOT_VERIFIED`, denominator effect `NONE`. |
| G03–G05 / U07–U12 | 271 | 76 `DISTINCT_REQUIREMENT`, 24 `CONSTRAINT`, 36 `CONDITIONAL`, 123 `SUBCHECK`, 3 `AGGREGATE_GATE`, 9 `MERGE_DUPLICATE` | Candidate approval `NOT_GRANTED`; all implementation `NOT_ASSESSED`, evidence `NOT_VERIFIED`, denominator effect `NONE`. The raw independent report is grouped, not 271 separate adjudications. |
| G06–G08 / U13–U18 | 249 | 13 `retain_distinct`, 43 `constraint`, 21 `conditional`, 31 `aggregate`, 60 `subcheck`, 74 `merge_duplicate`, 7 `NOT_VERIFIED` | Draft classifications; not approval or implementation evidence. |
| G09–G11 / U19–U24 | 179 | 40 `retain_distinct`, 16 `constraint`, 31 `conditional`, 5 `aggregate`, 83 `subcheck`, 4 `merge_duplicate` | Report conclusion says reconcile classes, conditionals, subchecks, duplicates and criteria before freezing any matrix. |

These counts are counts of proposed audit records. They are **not** the product progress denominator. The report vocabularies are not identical and must not be summed into a single number of requirements. Candidate-to-V4.1 row mappings remain to be adjudicated by actor, action, object, condition, outcome, and acceptance evidence. The V4.1 matrix remains 132 parent/index rows, all `NOT_VERIFIED`, with no populated atomic backlink cells.

## Next G00 work

1. Validate each source draft hash against its audit JSON `source_draft_sha256` where present.
2. Resolve each report’s record classification against the exact normative V3.1/V3.2 clause and the V4.1 matrix acceptance.
3. Preserve distinct conditional profile outcomes; do not count tests, constraints, subchecks, or parent aggregates as independent capability atoms without an independent pass/fail outcome.
4. Record exact crosswalk relation and any residual outcome for every candidate; reconcile the 151-row V3.2 candidate ledger separately.
5. Obtain independent review before freezing any atom ledger or denominator. DeepSeek/Qwen review remains pending; no provider was called for this archive.
