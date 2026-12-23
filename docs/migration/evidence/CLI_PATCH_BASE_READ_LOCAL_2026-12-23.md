# CLI patch base-file reader — local checkpoint — 2026-12-23

## Scope

- Branch `codex/v41-parallax-integration`; inspected HEAD `a51d74538f771d88e0c1fca008129599d0eca261`.
- Added `src/main/cli-patch-workspace.ts` and `src/main/cli-patch-workspace.test.ts`.
- Added `listCliUnifiedDiffTargets` to `src/main/cli-patch-proposal.ts` to identify normalized update/create/delete targets before an authorized local read.
- `readCliPatchBaseSnapshot` requires a canonical absolute workspace root, records a full Git object ID, rejects dirty/untracked affected paths, reads only listed targets, and never writes.

## Controls covered by this slice

- Path containment and platform-specific alias detection.
- Rejects protected credential/config paths, symlink traversal, non-directory parents, non-regular files, missing update/delete bases, and existing create targets.
- UTF-8 text only; maximum 1 MiB per file and 8 MiB aggregate.
- Create targets are checked absent and omitted from the returned base map.
- The parser then validates hunk context against the returned exact base text and generates full proposed contents plus hashes.

## Evidence

- `npm test -- src/main/cli-patch-proposal.test.ts src/main/cli-patch-workspace.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts --maxWorkers=1` — **PASS**, 3 files, 23 tests, exit 0. Coverage includes target listing, create/update/delete staging, stale or malformed hunk rejection, protected paths, missing/binary files, symlink traversal, and dirty affected-file rejection in a temporary Git repository.
- The first rerun hit Vitest's 20-second default timeout in the temporary-Git snapshot test without an assertion failure. The test timeout was raised to 60 seconds; a subsequent identical run passed 23/23 in 6.89 seconds. This addresses CI/host load variance and does not change production behavior.
- `npm run typecheck` — **PASS**, exit 0.
- `npm run lint` — **PASS**, exit 0.
- No workspace files were changed by these tests; no CLI or provider was run.

## Remaining status

This is an in-memory proposal preparation path exposed in the desktop mission UI. It is not yet connected to sandbox result binding, apply approval, transactional writes, recovery, or rollback. The Git check covers affected targets and does not freeze the complete worktree. CLI-to-project execution and matrix acceptance remain **NOT_VERIFIED**.
