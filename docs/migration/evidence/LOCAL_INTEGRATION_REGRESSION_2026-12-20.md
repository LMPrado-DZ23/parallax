# Local integration regression — Parallax, agents runtime and AI Bridge — 2026-12-20

## Execution context

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
- Branch: `codex/v41-parallax-integration`
- HEAD: `8d431417d46bc350cce8addaf9552b6593a90d49`
- Existing worktree changes were preserved. No commit or push was made.
- Tests used the existing shared Node `node_modules` junction recorded in `RUNTIME_SHUTDOWN_AND_RECOVERY_RETEST_2026-12-20.md`; lockfile reproducibility remains unverified.

## Results

- `npm test` at the Parallax root: PASS, 59 test files, 507 passed, 1 skipped, exit 0. Vitest emitted a non-failing Node warning that localStorage was unavailable without `--localstorage-file`.
- `python -m pytest tests -q` in `integrations/provider-bridge`: all cases reached 100%, then pytest teardown failed with `PermissionError [WinError 5]` while inspecting the global `pytest-current` link under `%TEMP%`; process exit 1. This first run is not recorded as PASS.
- Repeated with isolated temp root: `python -m pytest tests -q --basetemp C:\Users\lmpra\AppData\Local\Temp\parallax-provider-bridge-pytest-v41-20261220` → PASS, 279 passed, exit 0. Pytest reported the existing `pytest-asyncio` default-loop-scope deprecation warning.
- `npm run typecheck` at the Parallax root after the package review follow-up → PASS, exit 0.
- `node --test test/acp-session.test.js` in `integrations/agents-runtime` after adding the runtime/package version invariant → PASS, 21 passed, 0 failed, exit 0.
- `npm run check:goal-sources` in `integrations/agents-runtime` → PASS, 3 source snapshots checked, 0 mismatches, exit 0.

## Interpretation and limits

These commands establish local unit/integration regression results for the current source checkout and the current shared Python environment. They do not prove packaged distribution, clean-lockfile reproducibility, real provider OAuth/API access, real CLI task execution, end-user UI acceptance, or the full V4.1 feature-parity criteria. No V4.1 matrix row is promoted by these suite totals alone; G00 reconciliation and requirement-specific acceptance evidence remain required.

## Static review follow-up

- An independent static review found the CLI catalog declaration duplicated between runtime and Parallax. `src/shared/cli-discovery-catalog.d.mts` now re-exports both the value and type from the runtime source declaration. TypeScript typecheck passed.
- A runtime test now asserts `SERVER_VERSION === integrations/agents-runtime/package.json.version`; focused ACP tests passed 21/21. This guards the existing protocol client version from silently drifting during package releases.
- The reviewer noted that `src/shared/cli-discovery-catalog.mjs` re-exports from the runtime subtree. The standalone runtime bundle starts from `integrations/agents-runtime/src/index.js` and does not import that Parallax-side re-export; the bundle smoke passed before this type-only follow-up. Treat this as a monorepo source dependency, not a confirmed distributed-bundle escape. An isolated clean package install and standalone TypeScript-consumer test remain NOT_VERIFIED.
