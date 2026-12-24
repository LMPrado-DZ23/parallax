# Agents runtime full-suite recheck — 2026-12-22

## Environment and scope

- Checkout: Parallax unification branch `codex/v41-parallax-integration`.
- Runtime: `integrations/agents-runtime` on Windows x64, Node 26.13.1.
- No provider generation, OAuth login, paid model call, publish, deploy, commit, or push was performed during these test runs.
- A local Windows native prebuild was explicitly selected for CLI process tests: `native/prebuilds/win32-x64/dz23_workspace_napi.node`; direct load reported workspace ABI 2 and agent process ABI 2.

## Full suite

- Command: `node --test --test-concurrency=1 --test-timeout=120000`.
- Result before correction: **1097 tests; 1077 pass, 1 fail, 19 skip**; exit 1; duration about 46 minutes.
- The single failure was `completion needs test evidence recorded after the job started; old evidence is not enough`. It exhausted the test helper's default 6-second polling window while the mission continued asynchronously; cleanup then exposed a late `Mission not found` rejection. No other failure was reported.
- Skip reasons included unavailable Docker integration fixtures, Windows tests that intentionally do not permit replacing native containment, and native workspace tests requiring `DZ23_WORKSPACE_BACKEND=native`.

## Correction and focused verification

- Kept the acceptance assertion unchanged (`awaiting_acceptance`). Set this test's polling window to 60 seconds, matching its configured mission deadline, and added a 90-second test timeout so a genuinely nonterminal job still fails boundedly.
- Focused test command: `node --test --test-concurrency=1 --test-timeout=120000 --test-name-pattern="completion needs test evidence recorded" test/audit-410-missions.test.js` — **1 pass, 0 fail**, exit 0.
- Full affected file: `node --test --test-concurrency=1 --test-timeout=120000 test/audit-410-missions.test.js` — **42 pass, 0 fail, 0 skip**, exit 0, duration about 315 seconds.
- The complete 1097-test suite has not yet been rerun after this correction. Project-wide runtime suite status therefore remains **PARTIAL**, not PASS.

## Other gates in this block

- Runtime release manifest check: `npm run check:release` — PASS, 417 entries, no matched secret patterns.
- Runtime tracked-file allowlist: `npm run check:public` — PASS, 418 tracked paths and 417 public entries (the manifest itself is excluded from its own count).
- V4.1 atomic ledger, total product progress, and release readiness remain unreconciled / `NOT_VERIFIED`.
