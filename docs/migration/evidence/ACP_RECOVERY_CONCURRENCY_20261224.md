# ACP recovery initialization

Concurrent recovery calls could both observe a missing cached session, await profile verification, and create separate sessions for the same mission. Initialization now coalesces calls by project, mission and workspace root. Failed initialization releases the in-flight entry for a later retry.

`npm test -- --maxWorkers=1 src/main/single-flight.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-acp-profile-catalog.test.ts` — PASS, 19 tests, exit 0. Typecheck and lint passed. The coalescing tests exercise the shared initializer; full installed-app concurrent recovery remains unverified.

Persisted profile IDs are resolved through the catalog on recovery, which invokes the profile verifier. A stored routing decision digest is forwarded to the runtime. Re-evaluation of current adaptive routing metadata on recovery has not been established by this test.

## Adaptive metadata binding

New adaptive bindings also persist a digest of the selected profiles' routing declarations, including identity, capabilities, price evidence and expiry. Recovery refuses missing, expired or changed declarations. Older adaptive bindings without this digest require a new verified route rather than automatic recovery. Manual bindings remain compatible. The selected declarations are checked again after consent.

`npm test -- --maxWorkers=1 src/main/acp-routing-binding.test.ts src/main/dz23-acp-mission-bindings.test.ts src/main/dz23-acp-adaptive-route.test.ts` — PASS, 21 tests, exit 0. Typecheck and lint passed. The tests cover digest and persistence contracts; installed-app recovery remains NOT_VERIFIED.

The digest saved at binding is now the one checked after consent, with a further comparison immediately before persistence. Full desktop suite before that final adjustment: 734 passed, 1 skipped, exit 0. `npm run build` and lint passed after the adjustment. The full suite has not been rerun after it.
