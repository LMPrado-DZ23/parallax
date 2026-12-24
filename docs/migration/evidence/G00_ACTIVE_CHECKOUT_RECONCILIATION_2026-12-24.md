# G00 active checkout reconciliation — 2026-12-24

## Disposition

**G00: PARTIAL.** This is a read-only inventory and byte comparison of the current Parallax, DZ23 and AI Bridge working states. It is not a completed feature-to-requirement crosswalk, an independent audit, an installed-product acceptance, or a frozen atomic denominator. No source checkout was edited and no source delta was copied into the integration tree by this inventory.

The previous G00 parity note dated 2026-12-23 remains useful for the DZ23 file comparison, and its 23-identical/16-different result reproduced. Its Parallax SHA is stale for today's integration checkout. The 2026-12-19 AI Bridge crosswalk was based on `main` SHA `e5a76e0`; today's clean active AI Bridge branch is `codex/bridge-goal-continuity-v4` SHA `809ba88`, 300 commits after that base. The older crosswalk does not prove parity against this active branch.

## Canonical V4.1 kit observed

The six source-kit files were present under `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\outputs`:

| File | SHA-256 |
|---|---|
| `PARALLAX_DZ23_GOAL_MASTER_V4.1.txt` | `b67cbf2fa5946ce493c07c7c2ce203d6491823ec597e689ca9286bbd33b50c22` |
| `PARALLAX_DZ23_PLANO_MASTER_V4.1.txt` | `75ef56fdbd28ab067076ee9e3a2e19faad18fa7a2728e1ef884cd8e809bf3e74` |
| `PARALLAX_DZ23_MATRIZ_V4.1.csv` | `3a09d22e5758bfc5b172f7a725f8632489558d9c09ebef7b29f5c22e9d030124` before this G00 status update |
| `PARECERES_V4.1.csv` | `fe1b8eec2376926b9250f0ae3391f22f1b3b32a58665a3ed96efd26a92e5b17` |
| `CHANGELOG_V4.1.txt` | `7df0fc304b69b1c39689c47359be091abd97d618410657d1ceeea91acee90139` |
| `VALIDACAO_DOCUMENTAL_V4.1.txt` | `8c8b0d26cb38ee6ef62dfd87851dae4c0472b8afbecc48bd57f7cad5f66b4ea2` |

The matrix has 132 unique IDs and 36 columns. All 132 `Estado V4` cells were `NOT_VERIFIED`, and all atomic-link cells remained `PENDENTE_G00` before this update. The Plan explicitly says these IDs are not the atomic product denominator and functional progress remains `NOT_VERIFIED` until reconciliation. The earlier chat statement `0/132 — 0%` used an invalid denominator and is withdrawn. This checkpoint reports **functional progress: NOT_VERIFIED**, not zero percent.

## Current checkouts and preserved work

| Role | Checkout | Branch | HEAD | Local state observed |
|---|---|---|---|---|
| Destination integration | `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification` | `codex/v41-parallax-integration` | `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19` | 207 `git status --short` entries; 7,206 untracked paths from recursive Git inventory, including 2,978 regular files. Existing dirty work was preserved. Binary diff SHA-256 `4f4b06ca4ff632c5fa3ae01dba8d38d43618325f686eb5ad026dcf44e050e62e`; untracked-file manifest SHA-256 `ab918c019a54fb1e47755c02d9dc22abb0d2877ab3cc8175febe408529656df7`. |
| Active Parallax V4.1 tree | `C:\Users\lmpra\.codex\worktrees\goal-dz23\parallax-v41` | `codex/v41-dz23-runtime` | `eb622dcc85c9bd55774e792303e289ffbd6cc0bd` | 175 status entries; 50 tracked paths differ from HEAD; 262 untracked files. Binary diff SHA-256 `7cf56f72a29d8e80bfcece4014767b15296e119b44814d5b9577baecdde6a506`; untracked-file manifest SHA-256 `6408c18ba704368d4689f503b50b8ea6a718112337b002c664495e471664269c`. Preserved without edits. |
| Active DZ23 source | `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp` | `codex/goal-v3.1-g03` | `2a2c8085b7e41a52154f54d48647158780845191` | 39 tracked paths changed, no untracked files. Binary diff SHA-256 `4f3765daf137f9682a1c2118a7a9fa35b897e04e318e9c458c026d623e1cc973`. Preserved without edits. |
| Active AI Bridge source | `C:\Users\lmpra\.codex\worktrees\bridge-goal-continuity-v4\ai-bridge` | `codex/bridge-goal-continuity-v4` | `809ba881763c6d36a96c189c12de41f012d3dc9d` | Clean; no untracked files. This branch is 300 commits after the clean `main` baseline SHA below. |
| Clean Parallax baseline | `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-destination-v41` | `codex/v41-unification` | `531cbf335d30c52bcfa5a916e218dae119d68a97` | Clean. |
| Clean DZ23 baseline | `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\source-dz23-current` | `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | Clean. |
| Clean AI Bridge baseline | `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\source-ai-bridge-current` | `main` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | Clean. |

The integration Parallax branch and active Parallax V4.1 branch diverge from common base `531cbf335d30c52bcfa5a916e218dae119d68a97`: the active tree's committed branch has 2 commits after the base; the integration branch has 182. The two active Parallax trees must be reconciled; neither is a safe blanket replacement for the other.

## Byte-level delta reconciliation

### DZ23 active worktree to `integrations/agents-runtime`

Compared the 39 tracked source-worktree deltas against same-relative paths under the Parallax integration runtime:

- 23 paths are byte-identical.
- 16 paths exist at both locations but differ.
- 0 target paths are missing; 0 source paths are deleted; 0 source untracked paths.

The 16 divergent paths are `PUBLIC_FILES.json`, `docs/GOAL_PROGRESS_STATUS.md`, `src/acp-mission-executor.js`, `src/cli-providers.js`, `src/mcp.js`, `src/mission-dag.js`, `src/mission-manager.js`, `src/sandbox.js`, `src/server.js`, `src/tools.js`, `test/acp-mission-executor.test.js`, `test/audit-410-missions.test.js`, `test/cli-process.test.js`, `test/helpers-410.js`, `test/mission-acp-dispatch.test.js`, and `test/mission-manager-acp-executor.test.js`. Hash divergence does not choose which behavior is correct. Each needs contract and behavioral review.

### Active Parallax V4.1 tree to integration tree

- 50 tracked changes from active V4.1 HEAD: 48 existing same-relative target paths have different bytes; 2 paths are absent from the integration target (`packages/dz23-runtime/src/read-only-mission-projection.js` and its test); no source deletion was found.
- 262 untracked source-tree files: 18 are byte-identical to a target file, 23 exist at the target path with different bytes, and 221 are absent.
- The 221 absent paths comprise 138 release/profile artifacts, 44 documents, 35 `src` files, 2 build scripts, 1 workflow, and `THIRD_PARTY_NOTICES.txt`. The 138 artifacts include a local setup executable, unpacked Electron files, and a browser profile; they are inventory evidence, not source to copy or publish. The remaining absent docs/code/config paths require capability-level disposition.
- Non-artifact missing code/config includes desktop preferences and targets, Claude/OpenAI Responses bridges and translations, DSH import/profile/key flows, OAuth provider helpers, runtime build hooks, and related tests. Existing and differing code also includes context handoff, ACP mission binding/profile paths, mission/runtime consent, and provider gateway. The crosswalk drafts in the active tree are planning aids, not proof of parity.

### AI Bridge

The active clean AI Bridge branch is not `main`: `codex/bridge-goal-continuity-v4` is 300 commits past the local clean `main` SHA `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a`. The existing AI Bridge crosswalk explicitly uses `main` and a different Parallax branch/HEAD, so it is stale for the current source delta. A current branch-tip file/function/test comparison is still required; this note makes no AI Bridge parity claim.

## Real binary and runtime status

The active Parallax V4.1 tree contains an untracked `artifacts/v41-local-release` installer, unpacked Electron build, embedded runtime bundle, and profile-smoke data. Their presence does not prove that the binary is current, reproducible, installed, or the one used by a live app. This inventory did not execute, install, or hash-validate those binaries. Product installation and live runtime acceptance remain `NOT_VERIFIED`.

## Commands and evidence scope

Read-only commands included `git status --short --branch`, `git rev-parse HEAD`, `git remote -v`, `git worktree list --porcelain`, `git log -5`, `git rev-list --left-right --count`, and Python byte comparisons using `git diff HEAD --name-only -z`, `git ls-files --others --exclude-standard -z`, and filesystem `read_bytes()`. The successful inventory and comparisons returned exit code 0. Git emitted CRLF normalization warnings only; no normalization was performed.

The matrix row G00 is recorded as `PARTIAL`: current checkouts and path deltas are identified, but dirty-tree source deltas, runtime behavior, installation, redistribution provenance, atomic ID links, and independent reviews are not closed. DeepSeek and Qwen reviews remain pending; no external model call or additional cost was made. No commit, push, publication, deployment, deletion, or archive action was performed.

## Required next G00 work

1. Reconcile every non-artifact delta from the active Parallax V4.1 tree and active DZ23/AI Bridge sources by capability, contract, implementation, and test; preserve the two divergent Parallax trees until each disposition is explicit.
2. Compare the current AI Bridge branch `809ba88` to the integrated bridge by files, behavior, tests, licenses, and packaging; do not rely on the stale `main`-based crosswalk.
3. Inspect and verify the actual release/runtime artifacts on the exact integration SHA, including package provenance and repeatable build/install/rollback. Do not promote an untracked binary to source of truth.
4. Reconcile all 132 matrix IDs to the approved atomic requirement ledger and profiles; only then calculate functional progress.
5. Obtain independent DeepSeek and Qwen reviews when a no-additional-cost authorized route is available; keep them pending until actual results are received.
