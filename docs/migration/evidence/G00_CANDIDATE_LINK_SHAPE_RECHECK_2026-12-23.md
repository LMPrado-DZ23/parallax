# G00 candidate-link shape recheck — 2026-12-23

## Scope

This is a structural recheck of the existing draft candidate crosswalk against
the current V4.1 matrix bytes identified in
`G00_SOURCE_REF_FREEZE_2026-12-23.md`. It does not adjudicate semantic
equivalence, add or remove requirements, approve links, or establish a progress
denominator.

## Observed counts

| Check | Result |
|---|---:|
| Candidate rows in `G00_CANDIDATE_LEDGER_MASTER_UNIFIED_DRAFT_2026-12-22.md` | 151 |
| Candidate rows with at least one recognized V4.1 matrix ID in the proposed-link cell | 151 |
| Candidate rows with more than one recognized target ID | 133 |
| Candidate rows whose extracted target IDs do not exist in the current matrix | 0 |
| Candidate rows marked `ABSENT` in the proposed-link cell | 1 |
| V4.1 matrix rows / unique IDs | 132 / 132 |
| V4.1 matrix atomic backlink (`ID atômico vinculado`) cells populated | 0 |
| V4.1 matrix execution states `NOT_VERIFIED` | 132 |

The sole explicitly absent candidate is `V32-09-NATIVE-SESSION-HANDLE`. Its
proposed relation cell names `U04`, `U05`, and `D04` but labels the candidate
`ABSENT`; this must be semantically adjudicated against the full V3.2 source
clause and V4.1 acceptances. It is not evidence that these three IDs are
equivalent to the candidate or that a new ID is required.

## Interpretation

All candidate rows are structurally connected to one or more existing matrix
IDs, and every extracted target token exists in the matrix. This is only a
syntactic link check. A large majority of rows are many-to-many links (133/151),
so a target list by itself cannot distinguish exact coverage, partial coverage,
dependency, parent/child aggregation, duplication, or thematic relationship.
The V4.1 matrix currently has no populated atomic-backlink field, and the
candidate ledger is explicitly noncanonical. Consequently, neither the
candidate rows nor the 132 matrix IDs can serve as an approved atomic
denominator.

## Reproduction

PowerShell inspected the Markdown candidate table and imported the canonical
CSV using `Import-Csv -Delimiter ';'`. It counted the table rows, extracted
candidate-to-target tokens matching the V4.1 ID families, checked each token
against the matrix `ID` set, and counted `ID atômico vinculado` and `Estado V4`.
The exact source bytes and hashes are recorded in the source-reference freeze.

## Open G00 work

1. Adjudicate each candidate against its exact immutable source clause and
   acceptance text; record a relation class for every link.
2. Resolve `V32-09-NATIVE-SESSION-HANDLE` and other source obligations that
   remain absent or only partially covered without presuming a new requirement.
3. Split aggregate candidate acceptances where independent outcomes can fail
   separately, or define and test an acceptance rule that checks each outcome.
4. Populate the atomic crosswalk only after the mapping review; preserve all
   historical IDs and require independent review of coverage and duplicates.

**Disposition:** structural link validation `PARTIAL`; semantic adjudication,
atomic backlinks, denominator, and G00 acceptance `NOT_VERIFIED`.
