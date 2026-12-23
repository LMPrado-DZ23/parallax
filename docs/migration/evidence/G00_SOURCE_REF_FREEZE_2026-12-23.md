# G00 source reference freeze — 2026-12-23

## Purpose and scope

This record freezes the source and destination Git references observed for the
current G00 review. It does **not** certify function parity, approve the atomic
requirements ledger, or promote any V4.1 requirement. The source references are
immutable inputs for inventory and comparison; implementation and test claims
remain bound to their own evidence.

## Checkout and remote evidence

| Repository role | Local checkout | Local branch / state | Local HEAD | Remote `main` / `HEAD` |
|---|---|---|---|---|
| Destination Parallax | `work/parallax-unification` | `codex/v41-parallax-integration`; no tracked diff; 156 pre-existing untracked paths preserved | `a8f5115b461b0f345ef26b4de25c0d8b45b2572a` | Work branch resolves to the same SHA |
| Parallax source baseline | `work/source-parallax-main-clean` | detached; tracked clean; no untracked paths | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `main` resolves to the same SHA |
| DZ23 Subagents source | `work/source-dz23-current` | `main`; tracked clean; no untracked paths | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `main` resolves to the same SHA |
| AI Bridge source | `work/source-ai-bridge-current` | `main`; tracked clean; no untracked paths | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `main` resolves to the same SHA |

Remote references were read with `git ls-remote` against the three named GitHub
repositories. Local status and HEAD were read with `git status --porcelain=v1`
and `git rev-parse HEAD`. This proves reference equality at the observation time,
not that these snapshots contain every local or historical feature from other
branches, installed packages, or user machines. G00 must still inventory those
surfaces and compare the source trees function by function.

## Current canonical V4.1 input hashes

The six current files in the external `outputs` directory were hashed directly
with SHA-256. These hashes identify the bytes inspected during this checkpoint.

| Input | SHA-256 |
|---|---|
| `PARALLAX_DZ23_PLANO_MASTER_V4.1.txt` | `75EF56FDBD28AB067076EE9E3A2E19FAAD18FA7A2728E1EF884CD8E809BF3E74` |
| `PARALLAX_DZ23_GOAL_MASTER_V4.1.txt` | `B67CBF2FA5946CE493C07C7C2CE203D6491823EC597E689CA9286BBD33B50C22` |
| `PARALLAX_DZ23_MATRIZ_V4.1.csv` | `03CFD5A2EBF4BB935A7AE97ECC014F2B96FF232AEBF6B593E2EBA8803C959704` |
| `PARECERES_V4.1.csv` | `FE1B8EEC2376926B9250F0AE3391F22F1B3B32A58665A3ED96EFDC26A92E5B17` |
| `CHANGELOG_V4.1.txt` | `B629C7B06B2ED9FC945D36F822ABE1EA7907A78307EEC23692CEF91C28A46B31` |
| `VALIDACAO_DOCUMENTAL_V4.1.txt` | `8C8B0D26CB38EE6EF62DFD87851DAE4C0472B8AFBECC48BD57F7CAD5F66B4EA2` |

The matrix parses as 132 rows with 132 unique IDs and 36 columns; all 132
`Estado V4` values are `NOT_VERIFIED`. Its atomic backlink cells are not yet a
complete, approved denominator. Per Plan §18 and GOAL G00, product percentage
therefore remains `NOT_VERIFIED`; `132` is an index count, not progress.

The source candidate ledger remains `DRAFT / NOT_VERIFIED / NOT_CANONICAL`.
Its candidate count cannot be used as a denominator. An independent review of
that draft found that it can support exploratory adjudication but not a freeze:
source-to-candidate-to-atomic-ID decisions, relation types (equivalent, partial,
duplicate, dependency, or thematic), aggregate acceptance boundaries, and CLI
source provenance still need explicit adjudication. The review did not promote
any requirement.

## Verification and disposition

- `git status --porcelain=v1` and `git rev-parse HEAD` were checked in the
  destination and all three source checkouts.
- `git ls-remote` confirmed each source `main` SHA and the destination work
  branch SHA observed locally.
- SHA-256 was recomputed for each of the six current external V4.1 files.
- No source checkout was modified. Existing untracked destination paths were
  left untouched.
- Function inventory, clean-copy reproducibility, licenses/dependencies by
  frozen tree, atomic-ledger adjudication, DeepSeek/Qwen reviews, and G00
  acceptance remain open. This record is evidence of provenance only.

**G00 status: IN_PROGRESS.**

## Destination/source reference recheck — 2026-12-23 10:29 UTC

This addendum supersedes only the destination work-branch row above; the three
source `main` references and the six V4.1 document hashes were rechecked and
remain unchanged.

| Repository | Current local HEAD | Remote ref | Local tracked changes |
|---|---|---|---:|
| Destination Parallax | `e8cc216739238666ab557531ddbdd87ac302cc08` | `codex/v41-parallax-integration` = same SHA | 1 pre-existing modified G00 evidence file |
| Parallax source baseline | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `main` = same SHA | 0 |
| DZ23 Subagents source | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `main` = same SHA | 0 |
| AI Bridge source | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `main` = same SHA | 0 |

The destination `git status --porcelain=v1 --untracked-files=all` reported
7,174 untracked paths at this check. They were not staged or included in the
recent code/evidence commits. The count is dominated by local test/build and
artifact paths; the worktree is not clean. Existing and generated paths remain
preserved. No source checkout was modified.

The V4.1 matrix remains 132 rows with no atomic backlink values and all
execution states `NOT_VERIFIED`; this recheck does not approve a denominator.
The latest G00 delegated clause audits did not close the gap: §§01–05 and
§§06–10 reviewers returned incomplete evidence; §§11–16 returned only partial
candidate relationships, with no implementation promotion. No canonical matrix
field or requirement state changed.

CI for `dce70ba` completed successfully in all four jobs. CI for
`35d10ef529a88b6883db8ce048069665bdb59c1b` was cancelled after a subsequent
push, and CI for current documentation SHA
`e8cc216739238666ab557531ddbdd87ac302cc08` was in progress at this recheck.

**Current G00 status: IN_PROGRESS; atomic denominator and project percentage:
NOT_VERIFIED.**
