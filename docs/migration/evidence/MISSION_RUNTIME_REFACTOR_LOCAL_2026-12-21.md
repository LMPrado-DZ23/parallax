# Mission runtime module-size refactor

## Reason

The runtime's `npm run check` failed because `src/mission-dag.js` exceeded the repository's 500-line limit (599 lines) and `src/mission-manager.js` exceeded it (552 lines). The limit is enforced by `integrations/agents-runtime/scripts/check.mjs`; it was not relaxed.

## Changes

- Extracted DAG support functions into `src/mission-dag-support.js`; `mission-dag.js` remains the public facade and retains its existing exports.
- Extracted persisted queue specification construction/validation into `src/mission-queue-spec.js`; `mission-manager.js` reexports `MISSION_QUEUE_SPEC_LIMIT_BYTES`.
- Extracted in-process mission shutdown and owned-local cancellation operations into `src/mission-local-operations.js`; `mission-manager.js` retains the public API.
- Current source lengths: `mission-dag.js` 474 lines; `mission-manager.js` 479 lines.

## Verification

- `npm run check` in `integrations/agents-runtime`: PASS, 269 JavaScript files syntax-checked, 0 lint problems.
- `node --test test/mission-manager-acp-executor.test.js`: 11 passed, 0 failed.
- `node --test test/mission-complexity-signals.test.js test/mission-acp-dispatch.test.js test/mission-task-reconciliation.test.js`: 54 passed, 0 failed.
- `node --test test/mission-dlq-redrive.test.js`: 14 passed, 0 failed.
- `node --test test/mission-fencing.test.js`: 4 passed, 0 failed.
- `node --test --test-name-pattern="mission_start idempotency survives process restart|oversized serialized recovery spec" test/audit-410-missions.test.js`: 3 passed, 0 failed (filesystem restart replay, SQLite WAL restart replay, and oversized-queue admission refusal).
- Independent read-only subagent review of the DAG extraction reported no concrete regression, preserved public exports, no cycle, and no critical/high/medium findings; reviewer ran `node --test test/mission-manager-acp-executor.test.js test/roadmap-420.test.js` and reported 54/54 passed.
- Independent read-only subagent review of the manager/queue/local-operations extraction reported no concrete regression or module cycle in the inspected files. Its initial test count was inconsistent; after correction, its own report did not establish the requested 18-test set. Test evidence above is from direct command outputs in this checkout.
- An initial focused run after extraction exposed an undefined `safeDagRetryFailure` import and failed 2 of 11 ACP executor tests. The helper export/import was fixed, and the same file then passed 11/11.
- An earlier extraction attempt also temporarily omitted manager declarations; `now`, `SIMILAR`, and the `missionStartReplay` export were restored before the checks listed above.
- `git diff --check` returned exit 0 with existing CRLF normalization warnings in other changed files.

## Not verified

- The broad `audit-410-missions.test.js` process started by an agent did not provide a final exit code/output during this block; matching Node processes remained live. The three selected tests listed above ran in isolated temporary stores and passed, but no duplicate broad run was started while those older processes were active.
- This targeted coverage does not establish the full runtime test suite, Windows native process containment, packaged installation, ACP real-client execution, or V4.1 requirement completion.
- No V4.1 matrix row was promoted by these refactors or tests.
