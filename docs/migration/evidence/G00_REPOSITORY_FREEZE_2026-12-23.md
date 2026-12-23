# G00 repository freeze — 2026-12-23

## Scope

Read-only reconciliation of the three public repository `main` refs, the active DZ23 owner worktree, and the Parallax integration branch. No source checkout was modified by this inspection. The worktree used for this report is `codex/v41-parallax-integration`.

## Frozen repository revisions

| Repository/state | Local checkout | Branch/ref | Commit | Tree | Worktree |
|---|---|---|---|---|---|
| Parallax public baseline | `work/source-parallax-main-clean` | `main` | `531cbf335d30c52bcfa5a916e218dae119d68a97` | `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa` | 0 porcelain entries |
| DZ23 public baseline | `work/source-dz23-current` | `main` | `57233db61b4317b9678e217c326d8f7db9fbdb5f` | `e57af3118057abea5895ce2ba11c075d3fc31009` | 0 porcelain entries |
| AI Bridge public baseline | `work/source-ai-bridge-current` | `main` | `e5a76e0a767355bc8b3f4af5ddfae82f2a49228a` | `7bb64cbe8cd5fc94992ae0b141ad96cf35c10216` | 0 porcelain entries |
| DZ23 owner active worktree | `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp` | `codex/goal-v3.1-g03` | `2a2c8085b7e41a52154f54d48647158780845191` | `e07ced147666555ea5b920a7e738671191e7ef86` | 39 porcelain entries (tracked local changes, including staged additions) |
| Parallax integration | `work/parallax-unification` | `codex/v41-parallax-integration` | `d48236af380a89d44eb6e2f77775f943edc66e30` | `75fea195685cf922fb899b496585c27af97634be` | 1 tracked modification plus untracked artifacts; the tracked G00 file predates this report and remains unstaged |

The three `main` checkouts matched the corresponding remote `HEAD` and `refs/heads/main` returned by `git ls-remote`. The integration branch remote ref matched `d48236af380a89d44eb6e2f77775f943edc66e30` at inspection. Repository URLs were verified from each checkout's `origin`.

## Preservation and parity status

- The DZ23 active worktree is distinct from the clean public `main` baseline. Its 39 local paths are preserved; this report does not copy, reset, stage, or commit them.
- The earlier `G00_DZ23_ACTIVE_WORKTREE_PARITY_RECHECK_2026-12-23.md` recorded a path comparison against Parallax commit `6c88674e6a450994137b7087d07c435bd0f94d49`: 23 byte-identical paths and 16 differing paths. That snapshot predates the current integration HEAD and is not a current parity proof. The source runtime files require re-comparison at the frozen SHAs before G00 can pass.
- This freeze does not reconcile AI Bridge's function inventory or prove behavioral parity for any source function.
- The worktree has many untracked artifacts. This report intentionally does not add them to Git; only its exact file path should be staged if committed.

The per-file inventory `G00_MODULE_BYTE_PARITY_2026-12-23.csv` compares every tracked file at the three frozen public `main` commits with its current mapped Parallax path: Parallax paths at the root, DZ23 under `integrations/agents-runtime/`, and AI Bridge under `integrations/provider-bridge/`. It contains 381 rows: 243 byte-identical and 138 divergent; none are missing. A second pass recomputed the source and target SHA-256 values from disk and found 0 missing/hash mismatches and 0 duplicate source entries. Byte identity or path presence does not prove the function is wired into Parallax's sole user interface, that runtime behavior is equivalent, or that tests satisfy the V4.1 criterion. Each divergent path and each function still needs contract/behavior classification.

The active DZ23 owner worktree delta is separately inventoried in `G00_DZ23_ACTIVE_DELTA_PARITY_2026-12-23.csv` against target commit `6b68343856007b3b08ad3a166423cbedeb216657`. All 39 tracked local changes have a corresponding target path; 23 hashes match and 16 diverge. A second hash pass found 0 mismatches. Follow-up evidence in `G00_DZ23_ACTIVE_FUNCTION_RECONCILIATION_EXECUTION_2026-12-23.md` reconciles fourteen divergent paths at the behavior/test/check level, including mission lifecycle, ACP DAG/MCP dispatch, CLI process containment, Docker cleanup, schema/test harness, isolated ACP review, and the public release manifest. Two divergent paths remain: server composition and the source progress document. Neither worktree was overwritten. These active-worktree bytes are distinct from the public `main` baseline in the previous CSV.

## Matrix status

`Import-Csv -Delimiter ';'` against `outputs/PARALLAX_DZ23_MATRIZ_V4.1.csv` returned 132 rows, 132 unique IDs, and `NOT_VERIFIED=132`. No requirement is promoted by repository freeze alone. The matrix still needs an atomic function-to-requirement reconciliation and evidence references. Recorded verified progress remains `0/132`; product completion percentage and ETA are not derivable from this count.

## Clean-source test baseline

- DZ23 public `main`: `node --test` with provider/API-key/token environment variables removed in the child test process — 293 passed, 0 failed, 0 skipped, exit 0, 107.5 s. Before sanitization, one test inherited an operator credential and failed because the provider's explicit key correctly takes precedence over its alias. The focused test passed 1/1 with credential variables removed. The credential value is intentionally omitted from this record. No provider call was made.
- AI Bridge public `main`: `python -m pytest -q --basetemp <unique-work-temp>` — 227 passed, exit 0, 20.42 s. Pytest emitted a non-blocking `pytest-asyncio` fixture-loop-scope deprecation warning. No external provider call was made.
- Parallax public `main`: `npm test -- --maxWorkers=1` — could not start because `vitest` is not installed in this clean checkout (`vitest` was not recognized), exit 1, 0 tests collected. Dependencies were not installed. This baseline remains `NOT_RUN` until the dependencies are provided under an authorized reproducible setup.

These results characterize the source checkouts; they do not prove integrated Parallax parity. The CI for integration commit `7d502fc3e7f8e01d7f826e1a14a8787d1383eaa4` independently passed on GitHub Actions run 51347926187.

## Commands and results

- `git branch --show-current; git rev-parse HEAD; git rev-parse 'HEAD^{tree}'; git status --porcelain=v1` in each listed checkout — values recorded above; exit 0.
- `git ls-remote origin HEAD refs/heads/main` in the three public baseline checkouts — each local `HEAD`/`main` commit matched remote `HEAD` and `main`; exit 0.
- `git ls-remote origin refs/heads/codex/v41-parallax-integration` in the integration checkout — matched `d48236af380a89d44eb6e2f77775f943edc66e30`; exit 0.
- PowerShell `Import-Csv` matrix count — 132 rows, 132 unique IDs, all not verified; exit 0.
- PowerShell source-to-target inventory generator plus a second SHA-256/path validation pass — 381 rows; 243 byte-identical, 138 divergent, 0 missing, 0 hash mismatches, 0 duplicate entries; exit 0.
- PowerShell active-DZ23 delta inventory plus a second SHA-256/status validation pass — 39 tracked changes; 23 byte-identical, 16 divergent, 0 hash/status mismatches; exit 0.
- `node --test` in DZ23 baseline with credential variables removed — 293 passed; exit 0.
- `python -m pytest -q --basetemp <unique-work-temp>` in AI Bridge baseline — 227 passed; exit 0.
- `npm test -- --maxWorkers=1` in Parallax baseline — could not start (`vitest` unavailable); exit 1, 0 tests collected.

## Targeted runtime recheck

- `node --test integrations/agents-runtime/test/audit-410-missions.test.js` — 42 passed, 0 failed; exit 0. The active DZ23 source lifecycle counterpart also passed 42/42.
- `sandbox-docker.js` and `cleanup-queue-timeout.test.js` — inspected cleanup timeout wiring and fixture coverage; 3 s timeout is applied; Docker daemon integration was not run.
- `node --test integrations/agents-runtime/test/mission-manager-acp-executor.test.js` — 15 passed, 0 failed; exit 0. It contains the four corresponding ACP execution/cancellation cases found in the active DZ23 test file plus additional fallback, CLI reviewer, shutdown and recovery assertions. This is targeted evidence, not a complete source/worktree parity proof.
- `node --test integrations/agents-runtime/test/cli-process.test.js` — 4 passed, 0 failed, 0 skipped; exit 0. The three process-limit/cancellation cases in the active DZ23 test file are present in the target test, which adds a fail-closed Windows native-containment case. This confirms only the local process-adapter contract, not any authenticated provider CLI.
- `node --test integrations/agents-runtime/test/mission-acp-dispatch.test.js` — 19 passed, 0 failed, 0 skipped; exit 0. It contains all four source ACP dispatch cases, plus target CLI review, staged evidence and auditor-context cases.
- `node --test integrations/agents-runtime/test/mcp-acp-dispatch.test.js` — 2 passed, 0 failed, 0 skipped; exit 0; verifies ACP selection and fail-closed behavior at the local MCP handler.
- The target ACP suite was first run concurrently with other Node suites and reported one mission-admission shutdown assertion failure. Re-running the exact test alone with `node --test --test-name-pattern="shutdown closes mission admission and settles a mission already inside admission" integrations/agents-runtime/test/mission-manager-acp-executor.test.js` passed 1/1; treat the concurrent result as load-sensitive pending a serialized full-suite run.
- Active DZ23 source ACP suite — 27 passed, 1 failed. The failing case configures a 300 ms deadline and a 300 ms budget, so setup/validation time can consume the full deadline before launch. The mapped Parallax target test uses a 5 s deadline and a 300 ms budget. This discrepancy requires contract review and regression reconciliation; it is not evidence of parity. The owner worktree remains unchanged.
- This targeted recheck does not replace a serialized full runtime suite, complete destination integration tests, UI/build verification, or the V4.1 requirement-level evidence mapping.
- GitHub Actions run `51356092061` for commit `c942f9f506edd44e0621094a4e5d5ecdd5b9e538` — completed success across Desktop application, Provider bridge, Agents runtime, and Agents runtime (Windows Job Object).

## Disposition

G00 is `PARTIAL`, not passed. Repository refs and the active DZ23 dirty worktree are now explicitly distinguished. Remaining G00 work includes current per-function inventories for all three baselines and active DZ23 changes, a current behavioral/contract parity mapping, clean reproducible baseline runs, atomic matrix links, and independent review. No merge, release, or deployment was performed.
