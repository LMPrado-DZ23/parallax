# CLI patch proposal parser — local verification — 2026-12-23

## Scope

- Worktree: Parallax destination, branch `codex/v41-parallax-integration`.
- HEAD before this uncommitted slice: `a51d74538f771d88e0c1fca008129599d0eca261`.
- Added `src/main/cli-patch-proposal.ts` and `src/main/cli-patch-proposal.test.ts`.
- `listCliUnifiedDiffTargets` identifies normalized safe paths/operations before file reads. `parseCliUnifiedDiff` receives an exact caller-provided map of base file text and returns staged `create`/`update`/`delete` proposals with SHA-256 digests. Neither function has filesystem access or applies changes.

## Implemented checks

- Bounds patch size, file count, and line count.
- Rejects absolute, drive, traversal, quoted, whitespace, backslash, and duplicate paths; rejects rename/mismatched headers.
- Rejects binary and mode metadata, invalid/truncated hunks, stale base context, no-op updates, incomplete deletes, and no-newline markers.
- Handles plain unified headers and ordinary `diff --git` plus `index` headers, including CRLF file contents.
- Leaves the caller's base map unchanged.
- Rejects incomplete deletions and no-op updates.

This is a deliberately limited parser. It does not support path names with spaces, quoted Git paths, binary patches, mode changes, rename/copy, or files without a final newline. It is not connected to workspace reads, sandbox validation, owner apply approval, filesystem writes, recovery, or rollback. It does not close the CLI workspace-execution gap.

## Evidence

- `npm test -- src/main/cli-patch-preparations.test.ts src/main/cli-patch-sandbox-approval.test.ts src/main/cli-patch-sandbox-integration.test.ts src/renderer/src/cli-patch-approval-link.test.ts src/main/cli-patch-proposal.test.ts src/main/cli-patch-workspace.test.ts src/renderer/src/components/AgentRuntimePanel.test.ts --maxWorkers=1` — **PASS**, 7 files, 32 tests, exit 0, including a real local runtime approval for a prepared temporary Git diff.
- One preceding rerun hit the 20-second default Vitest timeout in the temporary-Git snapshot test; after raising only that test's timeout to 60 seconds, the identical focused command passed 23/23 in 6.89 seconds.
- `npm run typecheck` — **PASS**, exit 0 after both modules were added.
- `npm run lint` — **PASS**, exit 0 after the path validation and workspace reader changes.
- `node --test integrations/agents-runtime/test/dashboard-sandbox-420.test.js` — **PASS**, 18 passed, 0 failed, 6 Docker-dependent skips; includes the full Git object ID return assertion.
- The full test suite was not run for this slice.
- No CLI, provider, network, commit, push, or CI run was used.

## Acceptance status

The parser has focused local evidence for its supported subset, read-only workspace preparation, UI preview and preview-to-sandbox approval-base binding. Project-level CLI-04 remains **NOT_VERIFIED** because there is no original-workspace apply path, transactional integration or rollback, and no full E2E over the desktop consent/job flow. No V4.1 matrix requirement is promoted by this change.

## Independent review status

An independent read-only review of the earlier preparation-only version found that its captured `base_head` was not linked to the distinct sandbox approval flow. The binding was added in this block. A later independent review could not inspect the current files because its read access was unavailable; independent homologation of the new bridge is **PENDING**. The earlier review's TOCTOU and affected-target-only scope observations still apply to the read-only preparation helper. The preview does not prove sandbox validation or application.
