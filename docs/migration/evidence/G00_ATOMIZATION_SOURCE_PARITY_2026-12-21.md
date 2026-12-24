# G00 atomization source parity

## Verification

- Command: `node integrations/agents-runtime/scripts/verify-g00-atomization-parity.mjs C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs`
- Result: `G00_ATOMIZATION_PARITY=PASS source_ids=823 missing=0 unexpected=0 recommendation_mismatches=0 schemas=4 remaining_candidates=86 independent_audit_candidates=271 independent_sha256=verified` (exit 0).
- Command: `node --test integrations/agents-runtime/test/g00-atomization-parity.test.js`
- Result after adding strict independent-audit binding coverage and malformed-range negatives: 10 passed, 0 failed, 0 skipped (exit 0).
- The verifier checks four JSON source inventories against their draft Markdown candidate ledgers, the source hashes embedded in the verifier, expected candidate IDs and dispositions, and exact source-field fidelity for 86 remaining candidates. It now also checks the SHA-256 of the raw independent G03–G05 audit against the hash embedded in its expanded audit, validates grouped IDs/ranges without overlaps or undeclared candidates, expands the grouped decisions by candidate ID, and rejects changed disposition/reason, malformed/duplicate IDs, candidate-count drift, or any assertion that the candidate audit was approved or changed the denominator.
- Frozen and actual raw independent audit SHA-256: `ddebe000a048a133d4a3c0d4e3c0828b63cea72eee0c0083b5eeece094b2302f` (match).
- Independent read-only subagent review found an ambiguity in the first grouped-range parser. The parser was tightened to reject overlapping ranges and undeclared IDs; follow-up review reported the finding resolved and no additional concrete issue in scope. The reviewer also reported `npm test -- --test-name-pattern=G00` passing 130 tests. The focused commands above were run directly in this checkout; the broader agent-reported run was not independently repeated here.

## Interpretation and limits

This closes a source-copy/parity check for the existing V3.1 atomization audit artifacts and verifies the integrity/expansion of one recorded independent audit for the G03–G05 batch. It does not authenticate the human or model identity that authored that file. The 823 IDs are audit candidates, not an approved V4.1 atomic denominator. The 86 remaining candidates are explicitly crosswalk candidates. Their current classification and raw-source fidelity do not establish that they are distinct normative requirements, prove completeness against the full V4.1 scope, supply all acceptance tests/evidence, or receive the independent G00 review required by the plan.

## Current matrix family reconciliation

- Method: PowerShell `Import-Csv -Delimiter ';'` on `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv`; count unique row IDs and prefix families. Each of the four candidate JSONs was parsed for its `decisions`/`candidates` array and string `id` values.
- Matrix: 132 rows, 132 unique IDs, all `NOT_VERIFIED`. Prefix counts: A=9, CLI=5, D=13, DEST=4, G=12, H=18, INT=12, N=10, PLAN=18, PX=6, ROUTE=1, U=24.
- Candidate atom inventories: 823 unique IDs, all `V31:P:<family>:<sequence>` across the G00–G11 and U01–U24 families. Their IDs do not match V4.1 matrix IDs syntactically; a semantic crosswalk is required.
- `D`, `N`, and `PLAN10` rows are historical/tracking references under the Plan's alias and no-double-counting rules; they cannot be counted as extra canonical obligations merely because they appear in the matrix. The actual plan IDs are PLAN10-01 through PLAN10-18.
- This family count does not prove that an obligation is missing or covered. It does prove the 823 candidates and 132 matrix rows cannot be summed or directly treated as the denominator. V4.1 families still require clause-to-candidate-to-test/evidence reconciliation and independent approval.

No V4.1 matrix row was promoted. Current matrix state remains 132/132 `NOT_VERIFIED`; G00 remains open pending semantic mapping to the V4.1 source obligations, reconciliation of the 132 index IDs and any V4.1 additions, and independent review.
