# Windows N-API local smoke — 2026-12-20

## Executed

- Checkout: `C:\Users\lmpra\Documents\Codex\2026-12-09\pre\work\parallax-unification`.
- Branch: `codex/v41-parallax-integration`; base `HEAD`: `8d431417d46bc350cce8addaf9552b6593a90d49`.
- Toolchain: Cargo `1.100.1`, rustc `1.100.1`; target `x86_64-pc-windows-gnu` was already installed.
- `cargo build --locked --offline --manifest-path integrations/agents-runtime/native/workspace-napi/Cargo.toml --target x86_64-pc-windows-gnu` — PASS, exit 0. No dependency installation or network access was requested.
- Built DLL: `integrations/agents-runtime/native/workspace-napi/target/x86_64-pc-windows-gnu/debug/dz23_workspace_napi.dll`, 22,121,733 bytes, SHA-256 `53D9657939528F83455D0E531F3FBD9EF5B6622DFF3B1911DAAD2B930472C727`.
- The DLL was copied to a temporary `.node` path and removed after the smoke scripts completed.
- `runtime-smoke.mjs` — `NAPI_WORKSPACE_RACE=PASS` (20 swaps; 22 N-API reads/lists/searches; zero outside leaks) and `NAPI_WORKSPACE_SMOKE=PASS` (read/list, traversal and link denials, size limit).
- `process-smoke.mjs` — PASS: after the root process exited, the descendant heartbeat advanced; Job Object reported zero active processes and the descendant exited after termination.

## Distribution limitation

- `npm run check:agents-runtime-native` — FAIL because the configured `native/prebuilds/win32-x64/dz23_workspace_napi.node` is absent.
- `cargo build --locked --offline --manifest-path integrations/agents-runtime/native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` — FAIL because `link.exe` is unavailable. Visual Studio C++ Build Tools were not installed.
- The project’s `package-targets.json` names the MSVC DLL as the Windows release artifact. The GNU DLL smoke proves local Windows behavior for this build, but does not satisfy the project’s configured distributable target or installed-package gate. No artifact was copied into the release prebuild directory and no release-readiness claim is made.

No dependency was installed, no provider was called, and no commit, push, CI, deploy, or publication occurred.
