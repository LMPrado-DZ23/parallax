# Desktop target post-write verification

The MCP desktop target controller re-reads the local profile after a successful connect or disconnect response. A mismatched state returns `failed`. An unavailable post-write inventory returns `unconfirmed` to avoid claiming success or automatically repeating a potentially applied write.

EVIDENCE: `npm test -- --run src/main/dz23-mcp-desktop-target.test.ts` | PASS | 0 | 10 tests including no-op writes and unavailable post-write state.

EVIDENCE: `npm run typecheck` | PASS | 0.

Tests use controlled local callbacks. Actual installed desktop client configuration and end-to-end connectivity remain NOT_VERIFIED. No matrix status promoted.
