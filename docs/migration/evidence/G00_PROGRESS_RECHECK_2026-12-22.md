# G00 progress accounting recheck — 2026-12-22

## Current matrix observation

- V4.1 source matrix: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs\PARALLAX_DZ23_MATRIZ_V4.1.csv`.
- SHA-256: `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704`.
- Delimiter: semicolon. Rows: 132. Unique IDs: 132. `Estado V4=VERIFIED`: 0. `ID atômico vinculado` nonempty: 0.
- Raw index diagnostic: 0/132 rows verified = 0%. This is not the official project completion percentage.
- G00 has not approved a canonical atomic denominator, applicability profile, or all source-to-matrix links. Official progress therefore remains `NOT_VERIFIED`; do not infer a denominator of 132 from the index size.

## Superseded draft roll-up

`G00_PARENT_DECOMPOSITION_DRAFT.md` and `G00_CROSS_BATCH_INVENTORY_AUDIT.md` contain a historical provisional roll-up of 0/54 fully verified, 23/54 partial, 31/54 pending. Those 54 entries were parent-level analysis lines from an earlier G00 draft. They are not the current V4.1 matrix, not the canonical atomic denominator, and not a project completion percentage. Preserve the old text as history, but use this recheck for current progress reporting.

## Checkout state observed with this recheck

- Branch: `codex/v41-parallax-integration`.
- HEAD: `bc4ccfa`.
- `origin/main..HEAD`: 66 commits ahead; no push recorded in this checkpoint.
- `git status --porcelain=v1` count: 314 records. The worktree remains dirty; preserve existing changes.

## Verification

- PowerShell `Import-Csv -Delimiter ';' -Encoding utf8 <matrix>`; grouped ID, status and atomic-link counts → 132 rows, 132 unique IDs, 0 `VERIFIED`, 0 atomic backlinks.
- `Get-FileHash -Algorithm SHA256 <matrix>` → hash above.
- `git rev-parse --short HEAD; git rev-list --count origin/main..HEAD; git status --porcelain=v1 | Measure-Object` → `bc4ccfa`, 66, 314.

These observations do not approve functional behavior, release readiness, denominator, or schedule. ETA remains `NOT_VERIFIED` pending atomic denominator, remaining work and reliable capacity data.


