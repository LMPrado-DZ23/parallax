# G00 DZ23 DAG parallel test recheck — 2026-12-23

## Scope

Rechecked the active DZ23 worktree against its vendored Parallax runtime for
`mission DAG defaults to two active nodes when no parallel limit is supplied`.
No runtime source was changed in this recheck. The test deadline was raised from
60 seconds to 300 seconds so this concurrency assertion does not share a short
deadline with the separate deadline-expiration tests.

## Evidence

- Source worktree `C:\Users\lmpra\.codex\worktrees\goal-dz23\dz23-subagents-universal-mcp`,
  base HEAD `2a2c8085b7e41a52154f54d48647158780845191`: the isolated test passed
  1/1 in 78.35 seconds with the 60-second configured mission deadline.
- Destination before test-only adjustment, Parallax HEAD
  `c6741b9a7af9be59a743d4cde8dc5e59ebb714ce`: two isolated attempts with the
  60-second deadline failed under this host's observed scheduling delay. One
  did not reach two provider callbacks before the mission deadline; another
  reached two callbacks, released them, and then observed `deadline_exceeded`
  before the third provider callback was entered.
- A local, non-persisted diagnostic run of the destination with a 300-second
  deadline completed all three DAG nodes; `started=3`, `peak=2`, final status
  `awaiting_acceptance`. No provider calls were made.
- After changing only the test's configured deadline, command:

  ```text
  node --test --test-name-pattern="mission DAG defaults to two active nodes" integrations/agents-runtime/test/audit-410-missions.test.js
  ```

  Result: 1 passed, 0 failed, 0 skipped; test duration 40.58 seconds; process
  duration 42.22 seconds.
- `git diff --check` passed after the test-only change.
- Separate deadline regression command:

  ```text
  node --test --test-name-pattern="mission deadline aborts a stalled provider" integrations/agents-runtime/test/audit-410-missions.test.js
  ```

  Result: 1 passed, 0 failed, 0 skipped; test duration 14.61 seconds; process
  duration 18.42 seconds.

## Full local lifecycle suite recheck

After the test-only commit was pushed, the full destination lifecycle suite was
run serially:

```text
node --test integrations/agents-runtime/test/audit-410-missions.test.js
```

The local suite did not reach a final summary. It emitted failures for the
filesystem idempotency restart case, scoped in-process status, DAG parallelism,
mission-loop progression, paused-mission cancellation after restart, and
concurrent resume. Several neighboring retry, lease, and checkpoint cases
passed. The process remained in `a paused external job cannot cancel by
reviving a lease released during settlement` for over 20 minutes and was
interrupted. A focused run of that test with `--test-timeout=60000` ended as
cancelled by the test runner after 60 seconds. No root cause is established for
these local lifecycle results; they remain `NOT_VERIFIED` as product failures
because the host was extremely slow and the run lacked a final suite summary.

For the pushed commit `c98de5ede8cb5c23f87db2102662b7754f9245e0`, GitHub Actions
run `51318839965` completed successfully for the desktop, provider bridge,
agents runtime, and Windows Job Object jobs, including the configured full
runtime test gate. This remote result is not a replacement for the incomplete
local run; both observations are retained.

## Assessment and limits

The assertion remains unchanged: two nodes must start concurrently, the third
must remain pending until capacity opens, and all three must complete while peak
concurrency remains two. The longer configured deadline is specific to this
test; the separate stalled-provider deadline case passed with its original
deadline configuration.
This is evidence for one DAG scheduling case only. It does not establish full
mission lifecycle parity or G00 completion. The full 410-mission lifecycle
suite did not produce a final local summary and is not marked passed here. An
independent agent returned `PASS` based on supplied
evidence but explicitly could not inspect repository files or cite lines;
file-level independent review therefore remains `NOT_VERIFIED`.
