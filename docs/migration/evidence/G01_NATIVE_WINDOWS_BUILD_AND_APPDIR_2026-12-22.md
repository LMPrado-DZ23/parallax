# Windows native build and application directory verification

- Date: 2026-12-22
- Repository: Parallax worktree
- Branch: `codex/v41-parallax-integration`
- HEAD at start of block: `e15e16e`
- Scope: local Windows native addon selection/build and Electron `--dir` package only.

## Results

- `cargo build --locked --manifest-path native/workspace-napi/Cargo.toml --target x86_64-pc-windows-msvc` failed because `link.exe` was unavailable.
- The GNU Windows target built successfully. Loading with a restricted PATH containing Node and Windows system directories succeeded; inspected imports did not require MinGW runtime DLLs.
- `npm run build:agents-runtime-native`: PASS; GNU target selected and addon packaged to `integrations/agents-runtime/native/prebuilds/win32-x64/dz23_workspace_napi.node` (22,121,733 bytes).
- `npm run check:agents-runtime-native`: PASS; 20 directory swaps, zero outside leaks; Job Object ended child process and left zero active child processes.
- `npm run check:agents-runtime-bundle`: PASS; 39 tools listed and native addon copied into `dist/dz23-runtime/native/prebuilds/win32-x64/`.
- `npm run build`: PASS; TypeScript, Vite renderer (2,641 modules), and Electron bundles completed.
- `python integrations/provider-bridge/build_parallax_service.py`: PASS; PyInstaller produced `integrations/provider-bridge/dist/ParallaxProviderBridge.exe` (optional hidden-import warnings were logged).
- `npx electron-builder --win --x64 --dir --config dist/electron-builder-v41-local.yml --publish never`: PASS; generated `dist/release-v41-local/win-unpacked` with `resources/app.asar`, unpacked `.node`, `resources/dz23-runtime/src/index.js`, the runtime addon, `resources/ai-bridge/ParallaxProviderBridge.exe`, and `Parallax.exe`.
- `makensis.exe` was unavailable, so no NSIS installer was generated. This was a directory package, not an installer.
- No real provider/API/OAuth calls were made. No push, publication, or deployment was performed.

## Limits and matrix status

This is local build and packaging evidence, not full product homologation. It does not prove behavior on other Windows toolchains or machines, real-provider authentication, all feature parity, or the acceptance criteria of the canonical matrix. The matrix remains **0/132 verified; 132 pending**.
