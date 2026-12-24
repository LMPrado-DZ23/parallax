# V4.1 document reconciliation checkpoint — 2026-12-20

## Scope and authority

This is a dated reconciliation note for G00. It does not replace the six canonical kit files, change their content, alter the matrix, or promote any requirement. The six artifacts remain under `pre/outputs` and were read for this checkpoint. Their current SHA-256 values are recorded below.

## Current destination worktree

- Destination checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`.
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Branch reports `ahead 41` of `origin/main`; this does not mean these 41 commits contain this worktree's uncommitted changes.
- `git status --porcelain=v1` returned 222 lines. The checkout has staged, unstaged, and untracked work. No entry was reset, cleaned, stashed, or overwritten in this checkpoint.
- The separately inspected clean source snapshots remain DZ23 `57233db61b4317b9678e217c326d8f7db9fbdb5f`, AI Bridge `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`, and Parallax baseline `531cbf335d30c52bcfa5a916e218dae119d68a97`. These identify separate trees, not the active destination's working tree.

## Canonical artifact hashes observed

| Artifact | SHA-256 |
|---|---|
| `PARALLAX_DZ23_GOAL_MASTER_V4.1.txt` | `DD6B42EF99E7FF666C845E51038D0D2874B827D1595941950653D11DCC7299F7` |
| `PARALLAX_DZ23_PLANO_MASTER_V4.1.txt` | `166D124255DE0E9BA58D414AE1F7BAA68B154CD40B7ABDD225E993517DB07149` |
| `PARALLAX_DZ23_MATRIZ_V4.1.csv` | `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704` |
| `PARECERES_V4.1.csv` | `FE1B8EEC2376926B9250F0AE3391F22F1B3B32A58665A3ED96EFDC26A92E5B17` |
| `CHANGELOG_V4.1.txt` | `50169FA54BA400C1B9DE37DD81398CF7C9B1C918A9D6E6D811DF53C3C1D0F491` |
| `VALIDACAO_DOCUMENTAL_V4.1.txt` | `F7D45B4F94266A20BC2ED530ABACAE16B01EA544DBF4D1A4572541D6B925A429` |

## Matrix and denominator reconciliation

`Import-Csv -Delimiter ';' -Encoding utf8` on the matrix hash above returned 132 data records, 132 unique IDs, 36 columns, no duplicate IDs, and `Estado V4 = NOT_VERIFIED` on all 132 records. Current measured status: **0/132 verified; 132 pending; 0%**. This is a matrix count, not a measure of implementation completeness or release readiness.

Preserve the documented denominator history:

1. 127 IDs is the claimed V4.0 historical index; the independent V4.0 source CSV/ZIP and exact historical IDs have not been recovered, so preservation of those IDs remains `NOT_VERIFIED`.
2. 131 IDs is the later V4.1 index after adding `DEST-01` through `DEST-04`.
3. 132 IDs is the present V4.1 matrix after adding `ROUTE-01` while retaining the prior 131.

Do not rewrite old counts in prior entries as though they were contemporaneous errors. Add a correction to the documentary chronology where needed. Do not derive the missing 127 historical identifiers from titles or current implementation.

## Cross-document discrepancies

- `VALIDACAO_DOCUMENTAL_V4.1.txt` contains earlier snapshots reporting 131 as current; later appended text and the changelog report 132. The current CSV is the authority for the present structural count; earlier counts remain historical snapshots.
- The changelog and validation append the matrix hash with an unexpected leading NUL before `3CFD5A...`. A fresh PowerShell `Get-FileHash -Algorithm SHA256` on the exact current CSV bytes returned `03CFD5A...`. The first zero is part of the valid hexadecimal SHA-256; the NUL in the text field is not. Any future correction must remove the NUL and verify the full string against the file bytes.
- The current Pareceres file records the DeepSeek/Qwen review as pending/not executed. A previous `ROUTE-01` independent review marked `PARTIAL`; it is an issue report, not approval. Do not represent either item as a pass.
- Prior validation text says no code was integrated for that earlier documentary update. The current active worktree has extensive code changes; that historical statement does not describe today's tree. Conversely, today's local diffs do not prove semantic parity, authorship, tested behavior, or release acceptance.

## Evidence executed for this note

- `git status --porcelain=v1 --branch`, `git rev-parse HEAD`, and `git rev-parse --abbrev-ref HEAD` in the active Parallax destination: branch/SHA and 222 porcelain lines as recorded above.
- `git rev-parse HEAD` in clean source snapshots: three SHAs as recorded above.
- `Get-FileHash -Algorithm SHA256` for all six canonical files: exact values above.
- `Import-Csv -Delimiter ';' -Encoding utf8` plus uniqueness/status checks: 132 rows, 132 IDs, 36 columns, zero rows with status other than `NOT_VERIFIED`.
- No provider, OAuth, paid API, CLI agent, push, publication, deployment, or destructive Git operation was used for this checkpoint.

## Status and next action

G00 remains open. The missing historical V4.0 matrix, source-to-destination semantic function crosswalk, package-clean reproducible baseline, independent reviews, and requirement-level evidence are unresolved. Preserve existing work and continue a local vertical slice. In particular, route selection for ACP mission dispatch remains absent from the current dispatch path; any implementation must bind only trusted and sufficiently evidenced runtime candidates before consent, persist the selected route for idempotency/recovery, and fail closed when identity, capability, cost, or availability evidence is unknown. Until then, do not claim automatic CLI executor/auditor routing or promote `ROUTE-01`.
