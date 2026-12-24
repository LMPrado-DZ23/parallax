# G00 DZ23 active-worktree parity recheck — 2026-12-23

## Scope and preserved source state

The owner's active DZ23 source worktree is
`C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`,
branch `codex/goal-v3.1-g03`, base HEAD
`2a2c8085b7e41a52154f54d48647158780845191`. At inspection it had 39 tracked
changed paths and no untracked paths. It was not edited by this check. The clean
public-main source checkout is a different state and must not replace this
worktree in the migration inventory.

The Parallax integration worktree was at HEAD
`6c88674e6a450994137b7087d07c435bd0f94d49`. For each changed DZ23 path, the
relative path was compared to `integrations/agents-runtime/<path>` by SHA-256.

## Path comparison

| Result | Count | Paths |
|---|---:|---|
| Byte-identical in integrated runtime | 23 | `docs/CLI_DELEGATION_TRACEABILITY.md`; `docs/G00_ATOMS_G03_G05_U07_U12_DRAFT.md`; `docs/G00_CANONICAL_ATOMIZATION_RULES_DRAFT.md`; `docs/G00_CANONICAL_REQUIREMENT_RECONCILIATION_DRAFT.md`; `docs/G00_EXECUTION_COMPLETION_GATES_DRAFT.md`; `docs/G00_G05_U07_RECONCILIATION_DRAFT.md`; `docs/G00_GOAL_MASTER_ATOMIC_CROSSWALK_DRAFT.md`; `docs/G00_GOAL_SECTION_SOURCE_LEDGER_DRAFT.md`; `docs/G00_GOAL_SPLIT_REVIEW_SYNTHESIS_DRAFT.md`; `docs/G00_PLAN_SECTION10_CANONICAL_BACKLINK_LEDGER_DRAFT.md`; `docs/G00_SECTION10_CLAUSE_TO_UNIT_LEDGER_DRAFT.md`; `docs/G00_V32_CLAUSE16_UNIVERSALITY_CROSSWALK_DRAFT.md`; `docs/G00_V32_MASTER_CLAUSE_INDEX_DRAFT.md`; `scripts/package-smoke.mjs`; `scripts/verify-g00-plan10-ledger.mjs`; `scripts/verify-g00-v32-master-index.mjs`; `src/cli-egress-proxy.js`; `src/mission-cancellation.js`; `test/cli-egress-proxy.test.js`; `test/g00-plan10-ledger.test.js`; `test/g00-v32-master-index.test.js`; `test/mcp-acp-dispatch.test.js`; `test/tooling.test.js` |
| Different bytes; target path exists | 16 | `PUBLIC_FILES.json`; `docs/GOAL_PROGRESS_STATUS.md`; `src/acp-mission-executor.js`; `src/cli-providers.js`; `src/mcp.js`; `src/mission-dag.js`; `src/mission-manager.js`; `src/sandbox.js`; `src/server.js`; `src/tools.js`; `test/acp-mission-executor.test.js`; `test/audit-410-missions.test.js`; `test/cli-process.test.js`; `test/helpers-410.js`; `test/mission-acp-dispatch.test.js`; `test/mission-manager-acp-executor.test.js` |
| Target path absent | 0 | None |

Byte equality proves those 23 file contents are already present at the mapped
target paths. It does not prove those functions pass their acceptance criteria
in the integrated product. A different hash proves divergence only, not that the
source version is newer, better, or safe to copy. The 16 differing files require
behavioral and contract reconciliation; neither tree is to be overwritten.

## Focused test evidence

On the active DZ23 source worktree, Node `v26.13.1` ran:

```text
node --test test/acp-mission-executor.test.js test/mission-acp-dispatch.test.js test/mission-manager-acp-executor.test.js test/cli-process.test.js
```

Observed result: 28 tests passed, 0 failed, 0 skipped.

On the Parallax worktree at the HEAD above, Node ran:

```text
node --test integrations/agents-runtime/test/acp-mission-executor.test.js integrations/agents-runtime/test/mission-acp-dispatch.test.js integrations/agents-runtime/test/mission-manager-acp-executor.test.js integrations/agents-runtime/test/cli-process.test.js
```

Observed result: 66 tests passed, 0 failed, 0 skipped. These target tests include
read-only ACP review of staged evidence, staged proposal cleanup, persisted route
attempts and uncertain effects, CLI cleanup, mission shutdown, and the ordinary
delegate path. The source and target test counts are not comparable coverage
percentages; suites exercise different test sets.

Both trees also ran the changed mission lifecycle suite:

```text
node --test test/audit-410-missions.test.js
node --test integrations/agents-runtime/test/audit-410-missions.test.js
```

Observed result: source 42/42 passed; target 42/42 passed; no failures or skips.
The suite spawns local Node child processes for restart/recovery scenarios; no
provider calls were made. Across the four focused source test files, 26 of 28
test titles match a target title exactly. The other two are named `deadline ...`
in the source and `task budget ...` in the target; their reviewed assertions
cover the same no-launch and confirmed-cleanup outcomes, but title matching alone
does not establish full test-case equivalence.

## Reconciliation findings

- Both trees exercise ACP task execution and CLI process cleanup in focused tests.
- The target has explicit tests for staged read-only review and proposal lifecycle;
  the source-focused run does not cover those target-only cases. Preserve this
  target behavior when considering the source executor changes.
- The active source includes an ACP executor path, CLI output/cleanup handling,
  DAG dispatch and mission-status changes. They are candidate inputs for further
  parity review, not approved replacements.
- Source `src/cli-providers.js` uses process-tree cleanup. The target also uses
  `process-tree.js`, caps CLI output, exposes cleanup certainty, and has matching
  local tests. The non-identical code therefore needs comparison at contract and
  edge-case level before any port.
- This comparison does not yet establish all 39 local changes are represented in
  the Parallax product, because docs/status files and the 16 divergent paths need
  a file-by-file decision and end-to-end validation.

**Disposition:** source-delta inventory `PARTIAL`; 23 byte-identical paths
observed; 16 paths diverge; behavioral parity and G00 acceptance remain
`NOT_VERIFIED`. Do not cherry-pick or overwrite either worktree based on this
record alone.
