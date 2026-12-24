# ChatGPT sign-in cancellation during startup — 2026-12-23

## Defect

`src/main/chatgpt.test.ts` test `can cancel a sign-in that is waiting for the browser` timed out at 20 seconds when run by itself. Inspection showed `ChatGPTAuth.signIn()` assigned `this.pending` only after asynchronous discovery, host ID generation/persistence, and loopback listener startup. A cancellation requested during those awaits therefore had no active attempt to cancel.

## Correction

Register the attempt before asynchronous startup. Its cancellation signal now races discovery, host ID resolution, loopback startup, browser opening, and callback wait. Cancellation closes an already-started loopback immediately; if loopback startup resolves after cancellation, its completion handler closes the listener. Every preflight return clears the pending attempt and closes any listener.

## Evidence

- Before correction: `npm exec vitest -- run src/main/chatgpt.test.ts --maxWorkers=1 -t "can cancel a sign-in that is waiting for the browser"` — FAIL, one test timed out at 20 seconds.
- After correction: same focused command — PASS, 1 test / 8 skipped, exit 0.
- `npm exec vitest -- run src/main/chatgpt.test.ts --maxWorkers=1` — PASS, 9/9 tests, exit 0.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- Mission-session focused checks: uncertain-start reconciliation and ACP fail-closed/no-lease-token — each PASS alone, exit 0.
- Two MCP checks that failed in the aggregate run (read-only backup behavior and rejecting dispatch over read-only stdio) — both PASS in the focused run, exit 0.
- Agent runtime host CLI-adapter presence check fails its default 20 s timeout when isolated; with `--testTimeout=60000` it passed, but the test itself took about 33 s (Vitest total 62.17 s, including 24.84 s transform). This is a measured slow path, not a passing default test gate. Do not claim the full suite green or dismiss this as aggregate-only contention.

## Limits

The standard full suite after the earlier IndexedDB fix still had 7 timeout/cleanup failures in 4 test files and no unhandled IndexedDB error. It ran before this cancellation correction. The cancellation test now passes, but the agent host CLI-adapter path exceeds the default test timeout and needs performance/root-cause work. A full aggregate suite after both corrections is not yet verified. No commit, push, publication, or deployment was made.

## Checkout

- Branch: `codex/v41-parallax-integration`
- HEAD: `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19`
- Dirty worktree was preserved.
