# Reservation snapshot verification — 2026-12-24

Filesystem uses the usage transaction lock and ledger mirror checks. SQLite uses a read transaction with mirror checks. Redrive and reconciliation use the snapshot rather than independently paginated queries.

Initial combined run: 54/57 passed, exit 1. Three failures investigated. The SQLite crash fixture left a filesystem project lock after forced process exit. The isolated fixture now bypasses that lock to test SQLite rollback. The duplicate reservation test now verifies rejection at admission and successful reconciliation of the original reservation.

Targeted rerun: 3/3 passed, exit 0.
Command: node --test --test-name-pattern="duplicate reservation is rejected after snapshot|SQLite task reconciliation crash rolls back" integrations/agents-runtime/test/mission-task-reconciliation.test.js

The snapshot reflects one instant. Subsequent changes still require transactional checks during settlement. Full combined suite has not been rerun after the fixture changes. No release approval or remote CI claimed.

## Subsequent combined recheck

Combined suite after fixture fixes returned 55/57, exit 1. Two filesystem crash-recovery tests timed out with owner_host_identity_unknown. Both passed when rerun separately. The precise cause of the intermittent identity failure remains NOT_VERIFIED.

Host identity lookup now retries up to three times and shares an in-flight lookup. Failed lookups are not cached permanently. Lock ownership checks still require proven identity. Targeted rerun of the two filesystem cases, SQLite crash and duplicate admission cases passed 5/5, exit 0. The full combined suite has not been rerun after this last change.

Reservation and SQLite snapshot regression suite passed 18/18, exit 0, using node --test integrations/agents-runtime/test/budget-reservation.test.js integrations/agents-runtime/test/sqlite-memory-snapshot.test.js. Full combined redrive/reconciliation rerun remains pending after host identity changes.

Final combined redrive/reconciliation run after identity lookup changes passed 57/57, exit 0. Command: node --test integrations/agents-runtime/test/mission-dlq-redrive.test.js integrations/agents-runtime/test/mission-task-reconciliation.test.js
