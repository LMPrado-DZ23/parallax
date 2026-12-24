# G00 historical matrix provenance gap — 2026-12-21

## Current evidence

- Canonical source checked: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv`.
- SHA-256: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- The CSV currently has 132 rows and 132 unique IDs; all 132 statuses are `NOT_VERIFIED`, and all 132 atomic backlink cells are empty.
- Its IDs include `CLI-01`…`CLI-05` and `DEST-01`…`DEST-04`. Their presence in V4.1 does not prove which IDs were in the historical V4.0 index.
- The two archives originally named by the owner, `C:\Users\lmpra\Downloads\dz23-subagents-universal-mcp-main.zip` and `C:\Users\lmpra\Downloads\prompt master.7z`, are not present at those paths at this checkpoint.
- `git log --all --format= --name-only` in the destination checkout, filtered for matrix/V4.0 names, did not return a historical V4.0 matrix. The current tracked tree also has no V4.0 CSV. Search scope is limited to local Git history/tree and the exact Downloads paths above.

## Documentary discrepancy

- `outputs/VALIDACAO_DOCUMENTAL_V4.1.txt` lines 4–8 says V4.0 had 127 IDs and V4.1 preserved them plus `DEST-01`…`DEST-04`, yielding 131 IDs.
- The same validation file's later addendum states that the matrix maintains 127 IDs; the GOAL MASTER V4.1 line 149 describes the 127-row matrix as a coverage index.
- The current canonical CSV has 132 rows. The CLI crosswalk `docs/migration/evidence/G00_V31_CLI_ADDENDUM_RECONCILIATION_2026-12-22.md` lines 35–40 says `CLI-01`…`CLI-05` are among those 132 rows and remain unlinked/unverified.
- The validation file's later update (lines 73–76 and 86–87) and `CHANGELOG_V4.1.txt` lines 91 and 103–106 document the additional `ROUTE-01` row after the 131-row state. The stated numerical sequence is therefore 127 + four `DEST-*` rows + `ROUTE-01` = 132. These are successive counts, not one simultaneous count.
- The documents and matrix explain the count sequence, but the available evidence does not include the exact original 127-ID list needed to reproduce the claimed identity comparison. The current matrix SHA is not proof of the missing historical CSV's contents. No IDs were reconstructed, removed, or relabeled in this checkpoint.

## Independent audit

A separate read-only reviewer confirmed the 132 current rows and the documented numerical sequence, and also concluded that exact preservation of the original 127 IDs remains `NOT_VERIFIED`. The reviewer found no local Git history copy of the V4.0 matrix and did not edit files. Review scope does not establish absence in all remote or external storage.

## Status

- Historical V4.0 ID preservation: `NOT_VERIFIED`.
- Canonical atomic denominator and official project percentage: `NOT_VERIFIED`.
- Raw matrix diagnostic: **0/132 verified (0%)**; not the official project percentage.
- ETA in days: `NOT_VERIFIED`.
- Independent read-only audit of this discrepancy is pending; no approval is claimed.
