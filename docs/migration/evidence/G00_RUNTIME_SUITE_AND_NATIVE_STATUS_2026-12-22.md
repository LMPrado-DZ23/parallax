# G00 — DZ23 runtime suite, independent review and native-addon status

- Worktree: Parallax integration, branch `codex/v41-parallax-integration`, HEAD `8d431417d46bc350cce8addaf9552b6593a90d49`; dirty state preserved.
- RTK: `1.3.0`.

## Runtime tests

- Focused recovery/fencing command: `rtk npm test -- test/mission-dlq-redrive.test.js test/mission-task-reconciliation.test.js test/mission-fencing.test.js test/audit-410-missions.test.js`
- Result: PASS, 102 passed, 0 failed, exit code 0; duration 79.72s.
- Full runtime command: `rtk npm test`
- Result: PASS, 1,065 tests total; 1,035 passed, 30 skipped, 0 failed; exit code 0; duration 431.67s.
- All 30 skips reported `Windows Job Object addon is unavailable`; therefore these tests do not prove the protected Windows CLI/process containment paths.

## Independent review disposition

A read-only reviewer initially reported HIGH and MEDIUM shutdown findings. After I supplied the current code and reproduced test result, the reviewer retracted both: terminal persistence failure is rethrown through `job.settled` and observed by `Promise.allSettled`; the existing `runtime shutdown reports terminal-state persistence failure as unconfirmed` test covers that path. The server closes admission before stopping the queue worker and exits with failure if queue shutdown is unconfirmed. No HIGH or MEDIUM finding remains from those two reviewed claims. This is a bounded review of those shutdown paths, not approval of G00 or the project.

## Native addon build investigation

- Installed Rust targets include `x86_64-pc-windows-gnu` and `x86_64-pc-windows-msvc`.
- Offline GNU release build in an isolated TEMP target directory: `cargo build --locked --offline --manifest-path integrations/agents-runtime/native/workspace-napi/Cargo.toml --target x86_64-pc-windows-gnu --release` — FAIL, exit 101. `napi 3.17.0` panicked because `libnode.dll` was not found in any search path.
- `link.exe`, `cl.exe`, `vswhere.exe` and `lld-link.exe` were not discoverable; `C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe` is absent. Existing evidence also records the MSVC build failing because `link.exe` is unavailable.
- No compiler/toolchain or dependency was installed. No replacement addon was fabricated. Native containment remains NOT_VERIFIED and blocks the 30 skipped tests and installed Windows CLI verification.

## Impact

No matrix row was promoted. Tests establish the runtime regression suite except the explicitly skipped native-dependent paths. Native addon/package testing and complete V4.1 G00/G11 evidence remain open.

## Parallax integration build

- Command: `rtk npm run build`
- Result: PASS, exit code 0. The command passed all three TypeScript project checks, built the Vite production renderer (2,641 modules transformed) and bundled Electron main, server CLI and preload outputs.
- This is a local build of the dirty worktree. It is not the packaged Windows installer and does not cover the unavailable Windows native addon.
