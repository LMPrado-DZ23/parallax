# Parallax V4.1 canonical specification snapshot

This directory preserves byte-for-byte copies of the six V4.1 files named in the active GOAL update. It also includes the adaptive-routing addendum because the V4.1 changelog explicitly makes it normative for `ROUTE-01`. The originals remain in `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs` and were not modified.

`SHA256SUMS.txt` records the hashes of the seven copied specification files. Compare these files with the source paths before refreshing the snapshot. This directory is a controlled copy, not a replacement for the user’s originals.

## Matrix count reconciliation

The matrix has **132 rows, 132 unique IDs, 36 columns**, and all 132 execution states are `NOT_VERIFIED`; its atomic-backlink column has zero populated cells. `VALIDACAO_DOCUMENTAL_V4.1.txt` records 127 preserved IDs plus four destination IDs (131). The changelog resolves the extra row: the owner’s adaptive-routing addendum added `ROUTE-01` as the 132nd ID while preserving those 131. This is a documented additive requirement, not an unexplained duplicate. `ROUTE-01` has its own supplemental specification in this directory.

## Open review and execution state

- `PARECERES_V4.1.csv` lists `REV-01` (independent DeepSeek and Qwen review of the Plan and GOAL before implementation) as `PENDENTE_NOT_EXECUTADA`.
- The matrix is a requirements index, not an approved atomic progress denominator; every row remains `NOT_VERIFIED` and no atomic backlinks are populated.
- Hash preservation and document count do not prove code parity, real provider/host integrations, successful migration, G11, or release readiness.
