# Mission bridge test timeout recheck — 2026-12-24

## Checkout

- Repository: Parallax worktree `work/parallax-unification`
- Branch: `codex/v41-parallax-integration`
- HEAD before this local test-only adjustment: `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19`
- No commit or push was made. Existing worktree changes were preserved.

## Finding and adjustment

The runtime-host test `lists missions only for the selected project and keeps execution controls outside the workspace grant` performs a broad set of positive and negative project-scope, permission, mission, budget, reconciliation, lease, and cancellation checks. On this Windows host it exceeded Vitest's default 20-second per-test timeout. The timeout also interrupted cleanup and produced `ENOTEMPTY`.

Other integration tests also start real child processes and local services. The default 10-second MCP connection limit failed under local test load, so the Windows test fixtures now use a 30-second connection limit while production defaults remain unchanged. Two mission-session tests use 60-second per-test limits; the MCP status test uses 120 seconds; the runtime-host test uses 60 seconds. Assertions and production behavior were not weakened.

The SQLite snapshot test now compares persistent database and WAL files. It excludes SQLite's `-shm` sidecar, which is mutable shared-memory coordination state and changed during a read while the writer connection remained open. The first full run reached that assertion and showed only the `-shm` hash changing; a subsequent focused run passed after the check was narrowed to persistent files.

## Evidence

- Before adjustment: `npm exec vitest -- run src/main/agent-runtime-host.test.ts --maxWorkers=1 -t "lists missions only for the selected project"` — FAIL, 1 test timed out at 20,000 ms; cleanup then reported `ENOTEMPTY`; exit 1.
- Diagnostic run before adjustment: same focused test with `--testTimeout=60000` — PASS, 1 passed / 10 skipped, Vitest total duration 41.98 s, exit 0.
- After the per-test timeout adjustment, standard focused command (no timeout override): `npm exec vitest -- run src/main/agent-runtime-host.test.ts --maxWorkers=1 -t "lists missions only for the selected project"` — PASS, 1 passed / 10 skipped, Vitest total duration 28.12 s, exit 0.
- `npm exec vitest -- run src/main/dz23-mcp.test.ts --maxWorkers=1 -t "returns bounded status counts for a mission in the requested isolated project store"` — PASS, 1 passed / 16 skipped, duration 61.31 s, exit 0. Near-limit duration remains a performance concern.
- `npm exec vitest -- run src/main/dz23-mcp.test.ts --maxWorkers=1 -t "lists missions only for the requested project"` — PASS, 1 passed / 16 skipped, duration 101.60 s, exit 0. This is a slow focused integration path.
- After the SQLite sidecar assertion and fixture connection-limit updates: `npm exec vitest -- run src/main/dz23-mcp.test.ts --maxWorkers=1 -t "lists SQLite missions from a verified snapshot"` — PASS, 1 passed / 16 skipped, 22.44 s, exit 0.
- After fixture connection-limit updates: `npm exec vitest -- run src/main/dz23-mcp.test.ts --maxWorkers=1 -t "returns bounded status counts for a mission"` — PASS, 1 passed / 16 skipped, 44.72 s, exit 0.
- `npm test -- --maxWorkers=4` after the initial timeout adjustments — FAIL, 5/82 test files, 8 failed tests, one unhandled cleanup rejection. A separate Vitest process was active in another checkout at the same time; this run also exposed the transient SQLite SHM assertion and several process/loopback timeout failures.
- Final complete suite: `npm test -- --maxWorkers=2` — PASS, 82/82 files, 714 passed, 2 skipped, duration 526.65 s, exit 0. The other checkout's Vitest remained active during part of this run.
- `npm run typecheck` at the repository root — PASS, exit 0.
- `npm run lint` at the repository root — PASS, exit 0.
- `npm run check` in `integrations/agents-runtime` — PASS; 285 JavaScript files syntax checked, 0 lint problems, exit 0.
- `git diff --check` — PASS, exit 0. Git emitted a CRLF normalization warning for the already-dirty `src/main/index.ts`.

## Matrix progress and limits

The current external V4.1 matrix has 132 unique IDs; before the G00 reconciliation, all 132 `Estado V4` cells were `NOT_VERIFIED`. The Plan explicitly says these IDs are not the atomic product denominator and functional progress remains `NOT_VERIFIED` until reconciliation. The earlier chat statement `0/132 — 0%` used an invalid denominator and is withdrawn. The focused test results are not yet reconciled to approved atomic criteria, so this checkpoint reports **functional progress: NOT_VERIFIED**, not a percentage.

There is no evidence-based project completion ETA in the matrix; days remaining are `NOT_ESTIMABLE` until the G00 reconciliation, atomic requirement links, dependencies, and estimates are recorded. This is not a claim that no implementation work exists.

The active GOAL prohibits push. GitHub Actions therefore has no CI run corresponding to this local adjustment.
