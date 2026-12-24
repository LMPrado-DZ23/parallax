# Mission intent concurrency

The desktop process now serializes intent-store operations by absolute ledger path across store instances. Windows keys are case folded. This protects concurrent sessions in the same process. Cross-process and filesystem alias locking remain NOT_VERIFIED.

EVIDENCE: `npm test -- --run src/main/dz23-mission-intent-store.test.ts src/main/dz23-mission-runtime-session.test.ts` | FAIL | 1 | 32 passed, 1 runtime start outcome unknown during a loaded run.

EVIDENCE: `npm test -- --run src/main/dz23-mission-runtime-session.test.ts -t 'keeps one runtime, fails closed for ACP without executor and hides lease token'` | PASS | 0 | 1 passed, 27 skipped on isolated rerun. The root cause of the earlier failure is NOT_VERIFIED. Do not infer full-suite success from this rerun.

The original mission adapter is locally implemented with a bounded provider DAG contract. Its native UI/MCP dispatch and trusted policy configuration remain unconnected. Full original contract parity remains open.

Following independent review, the intent ledger also uses an atomic directory lock with a five-second acquisition bound. Existing pending intents require reconciliation, admitted receipts reject conflicting job IDs, and admitted starts return the recorded receipt. A stale lock fails closed and requires inspection. The lock test exercises an externally held directory, with a multi-process stress test still pending. Generic readiness no longer verifies arbitrary profiles as if they were selected for a mission. The actual ACP start resolves its selected profiles before dispatch and again after consent.

EVIDENCE: `npm test -- --run src/main/dz23-mission-intent-store.test.ts src/main/dz23-acp-mission-bindings.test.ts` | PASS | 0 | 15 passed.

EVIDENCE: `npm run typecheck` and `npm run lint` | PASS | 0.
