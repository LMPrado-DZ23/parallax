# Original mission route and process lock

The bounded original mission route supports one provider worker and one independent reviewer, explicit policy, native consent, durable request binding and original idempotency-key conflict detection. Unsupported original modes remain unimplemented.

EVIDENCE: `npm test -- --run src/main/dz23-mission-intent-store.process.test.ts src/main/acp-profile-readiness.test.ts` | PASS | 0 | 11 tests, including real Node child processes.

EVIDENCE: `npm test -- --run src/mcp/packaging.test.ts src/mcp/original-mission-runtime.integration.test.ts src/main/dz23-original-mission-route.test.ts` | PASS | 0 | 12 tests. MCP integration uses controlled desktop callbacks and loopback HTTP.

Full regression before manifest correction: 777 passed, 1 skipped, 1 failed, exit 1. Failure was missing tool declarations in MCPB manifest. Manifest corrected and packaging tests passed on rerun.

Final regression after correction: `npm test -- --maxWorkers=2` | PASS | 0 | 91 files passed, 778 tests passed, 1 skipped. Node reported localStorage warnings and Git reported line-ending warnings in test fixtures. The skipped test remains unverified.

EVIDENCE: `npm run typecheck; npm run lint; git diff --check` | PASS | 0 | after correcting test typing.

Profile selection now rejects duplicate or missing selected IDs. Actual profile verification remains at dispatch. External provider execution, complete original mission parity and release acceptance remain NOT_VERIFIED.
