# Gateway refresh and OAuth request binding

Baseline `8cc94e6f148bff9c317721c68c1e2db1af08c0b5`, local changes.

Independent read-only review identified stale gateway refresh responses overwriting newer UI state. The panel now checks refresh generations after both request batches and before error and busy updates. Unmount invalidates outstanding refreshes. A helper test exercises reversed completion order and invalidation. Full interactive component behavior remains NOT_VERIFIED.

Separately, concurrent OAuth requests now bind an in-flight request ID to its provider for both begin and cancel. A controlled-promise test verifies that a second provider cannot reuse that ID.

EVIDENCE: `npm test -- --run src/main/dz23-mcp-provider-oauth.test.ts src/renderer/src/components/settings/bridge-refresh.test.ts src/renderer/src/components/settings/ProviderBridgePanel.test.ts` | PASS | 0 | 18 tests.

EVIDENCE: `npm run typecheck` and `npm run lint` | PASS | 0.

No matrix status promoted. No external provider calls or push.
