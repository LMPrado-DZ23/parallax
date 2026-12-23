# G00 — Parallax clean-source baseline test recheck

Date: 2026-12-23
Source checkout: `work/source-parallax-g00-verification`
Frozen source commit: `531cbf335d30c52bcfa5a916e218dae119d68a97`
Frozen tree: `80e56f7e6a0f3908b5be872d98eceedb1f77e2fa`

## Environment and commands

- `npm ci` — completed successfully in the isolated checkout. npm reported 37 dependency vulnerabilities (7 low, 12 moderate, 16 high, 2 critical); no dependency changes were made.
- `npm test -- --maxWorkers=1` — full Desktop suite did not pass: 25 test files, 24 passed and 1 failed; 258 tests passed, 1 failed, 1 skipped. `src/main/cli-agents.test.ts` timed out after 20 seconds in `scan marca instalada, usável e motivo, rodando só --version`.
- Reproduction in isolation: `node node_modules/vitest/vitest.mjs run src/main/cli-agents.test.ts --testNamePattern="scan marca instalada, usável e motivo, rodando só --version" --maxWorkers=1` — PASS, 1 passed, 80 skipped, exit 0, 10.92 seconds.

## Interpretation

The isolated test passing after the full-suite timeout is consistent with runner-load sensitivity. It does not turn the failed full-suite baseline into PASS, and does not prove the test is stable under the full suite. The timeout occurred in the frozen source checkout, outside the integration diff.

No V4.1 matrix row is promoted from `NOT_VERIFIED` based on this recheck. G00 and full regression remain open.
