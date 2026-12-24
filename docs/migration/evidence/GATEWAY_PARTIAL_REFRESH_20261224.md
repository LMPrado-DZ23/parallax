# Gateway partial refresh

The Parallax provider panel now applies each successful local gateway response independently. Failure of catalog, desktop targets, settings, credentials, results or routing no longer prevents other successful sections from refreshing. Failed sections retain their prior state and the panel reports partial failure. Successful empty responses still clear old items.

`npm test -- --maxWorkers=1 src/renderer/src/components/settings/bridge-refresh.test.ts src/renderer/src/components/settings/ProviderBridgePanel.test.ts` — PASS, 5 tests, exit 0. Typecheck, lint, production build and `git diff --check` passed. Tests cover the response application helper and catalog search. Interactive desktop behavior and real provider authentication remain unverified.
