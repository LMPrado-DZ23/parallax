# Responses instructions

Baseline: 8cc94e6f148bff9c317721c68c1e2db1af08c0b5, local uncommitted changes.

The desktop bridge now forwards combined system and developer instructions in the Responses `instructions` field. The local integration test exercises the desktop host, Python proxy and a loopback HTTP upstream, asserting the upstream receives the instructions and user message.

EVIDENCE: `npm test -- --run src/main/provider-bridge-host.integration.test.ts` | PASS | 0 | 2 tests passed | local fixture only.

EVIDENCE: `npm run typecheck; npm run lint` | PASS | 0 | TypeScript and lint.

EVIDENCE: `git diff --check` | PASS | 0 | CRLF normalization warning for existing index.ts change.

Real external provider compatibility and matrix acceptance remain NOT_VERIFIED. No push or paid request performed.
