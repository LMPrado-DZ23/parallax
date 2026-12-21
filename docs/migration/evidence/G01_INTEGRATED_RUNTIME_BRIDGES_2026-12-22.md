# G01 — Integrated runtime and provider bridge verification

Date: 2026-12-22
Worktree: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`
Branch at verification: `codex/v41-parallax-integration`
HEAD at verification start: `9703fefbb43808de554c599dbd74e0df3b1c1fd0`
Scope: local tests and release integrity for the incorporated DZ23 runtime and AI Bridge source. No live provider call, OAuth login, publication, deployment, or push.

## AI Bridge

- Command: `python -m pytest tests -q --basetemp .pytest-tmp-codex-20261222` from `integrations/provider-bridge`.
- Result: PASS, 301 passed, exit 0 (25.16 seconds).
- A first run without a dedicated `--basetemp` also completed all 301 assertions but exited 1 while pytest cleaned a shared `%TEMP%\pytest-of-lmpra\pytest-current` path (`PermissionError: WinError 5`). Re-running with the project-local unique temp path completed normally. A pytest-asyncio fixture-loop deprecation warning remains.
- These tests are offline and do not prove live provider, OAuth, desktop client, or packaged installer interoperability.

## DZ23 agent runtime

- `npm test` from `integrations/agents-runtime`: PASS, 1,069 total; 1,034 passed, 35 skipped, 0 failed, exit 0 (313.166 seconds). The skipped cases include native workspace/Windows Job Object paths because no addon was configured for that run.
- `npm run check`: PASS; 270 JavaScript files syntax checked, 0 lint problems.
- `npm run check:release`: initially FAIL because `scripts/verify-g00-atomization-parity.mjs` had changed while its `PUBLIC_FILES.json` hash was stale. Refreshed 15 hashes for the current changed files using the repository's `canonicalReleaseBytes` function. Re-run: PASS, version 4.4.1, 410 listed files, no matched secret patterns.
- `npm run check:public`: PASS, 411 tracked files and 410 listed files (the manifest does not list itself).
- The hash refresh updates integrity values only; it does not claim the integrated product is release-ready.

## Windows native workspace/process addon

- `cargo build --locked --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc`: FAIL, exit 1; `link.exe` is absent from this machine.
- `cargo build --locked --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-gnu`: PASS, exit 0 using the installed MinGW toolchain.
- Copied the generated GNU DLL to a `.node` filename under the ignored Cargo `target` directory and loaded it in the current Node runtime. The module exported `WindowsJobProcess`, `WorkspaceRoot`, `agentProcessAbiVersion`, and `workspaceAbiVersion`.
- With `DZ23_WORKSPACE_BACKEND=native` and `DZ23_WORKSPACE_NATIVE_ADDON` set to that local artifact: `node --test test/native-workspace-lifecycle.test.js test/acp-readonly-filesystem.test.js test/acp-staged-filesystem.test.js` — PASS, 18/18, exit 0.
- With the addon path supplied as both `DZ23_WORKSPACE_NATIVE_ADDON` and `DZ23_WINDOWS_JOB_ADDON_PATH`, while leaving `DZ23_WORKSPACE_BACKEND` unset: `node --test test/acp-process.test.js test/cli-process.test.js test/account-providers-430.test.js test/sandbox-process.test.js test/sandbox-approval-u09.test.js` — PASS, 38 passed, 6 skipped, 0 failed, exit 0. The six skipped cases are not proven by this harness; test output identifies Windows production-launch injection limitations and the POSIX-only descendant test.
- An exploratory combined run also set `DZ23_WORKSPACE_BACKEND=native` while including `workspace.test.js`; its Git read-only tests failed with the expected `workspace_backend_unsupported`, since Git/patch operations intentionally are unavailable under the native workspace backend. The correct split runs above passed.
- The first addon-enabled U09 run exposed a stale assertion: a malformed unified diff correctly returns `invalid_request` after schema and approval checks when the native runtime is available, while the no-addon path returns `sandbox_setup_failed`. Updated the test to accept and assert the exact invalid-diff classification. Re-run of `sandbox-approval-u09.test.js` with the native addon: PASS, 6/6, exit 0; the containing process suite then passed 38 tests with 6 skips.
- The GNU debug addon was kept in Cargo's ignored `target` directory. It was not copied into `native/prebuilds`, so this does not prove the production MSVC package or installer.

## Overall status

The source-level integration suites and local integrity gates passed within the limits above. G01 still requires the full MCP/CLI/client contract, schema, authorization, errors, progress, cancellation and actual client verification. Native production packaging and the 35 full-suite skip cases remain unresolved. The canonical V4.1 matrix remains at 132 `NOT_VERIFIED` rows; this work does not promote an atomic requirement or change verified progress from 0/132 (0%).
