# Local Windows installer build — 2026-12-24

## Scope and checkout

- Repository: Parallax destination checkout.
- Branch: `codex/v41-parallax-integration`.
- HEAD: `3640cb79279ed3df5d8c4b283dec8e8bee0d0b19`.
- This is local build evidence only. No commit, push, release, deployment, or installer installation was performed.

## Commands and results

- `npm test -- --maxWorkers=2 --reporter=dot` — **PASS**, exit 0; 82 files passed, 718 tests passed, 2 skipped.
- `npm run build` — **PASS**, exit 0; TypeScript checks, Vite renderer build, and Electron main/preload bundle completed.
- `node scripts/build-agents-runtime-native.mjs` with `PARALLAX_WINDOWS_RUST_TARGET=x86_64-pc-windows-gnu` — first attempt **FAIL**, exit 1, because the local GNU N-API build dependency could not find `libnode.dll`. Repeated with the already prepared local `LIBNODE_PATH` and passed; the win32-x64 native package was 2,385,060 bytes. This GNU support path therefore relies on a local Node import-library setup not provisioned by this script.
- `node scripts/check-agents-runtime-native.mjs` — **PASS**, exit 0; workspace race/smoke, process containment, installation smoke, and Electron `44.5.1` N-API 10 smoke passed. The Electron smoke now executes workspace read/list, traversal rejection, and temporary native-addon installation.
- `npm run dist:win` with the same GNU target and local `LIBNODE_PATH` — **PASS**, exit 0. Provider Bridge PyInstaller build, runtime bundle check, desktop build, and electron-builder NSIS packaging completed.
- `Get-AuthenticodeSignature release/Parallax-Setup-0.4.6.exe` — **NotSigned**. electron-builder output included signing steps, but Windows reports that the produced installer has no valid Authenticode signature.
- Launching `release/win-unpacked/Parallax.exe --version` started three Parallax processes and did not exit as a version command. Those exact processes, started by this smoke, were stopped. This proves process startup only; it does not prove visual acceptance, provider connectivity, mission execution, or installed-product behavior.
- `git diff --check` — **PASS**, exit 0; Git emitted line-ending normalization warnings on existing dirty files only.

## Produced artifacts

| Artifact | Size | SHA-256 |
|---|---:|---|
| `release/Parallax-Setup-0.4.6.exe` | 144,748,155 bytes | `1D903AA4616FA164E060524467A9BDE0E30BE9AD2F11B5FB389F1B4277B96C9B` |
| `release/win-unpacked/Parallax.exe` | 245,726,208 bytes | `70813F76DDE3E01C298A190EE4D4E11EDE68BBC8EFEE459F13E39697053B2A75` |
| `release/win-unpacked/resources/ai-bridge/ParallaxProviderBridge.exe` | 29,834,431 bytes | `904A037BA78A58547A8CC4A645FEEAE6A7981AA781EFD6D69572E4E0125CF151` |

## Remaining verification

- The canonical V4.1 matrix still has no approved atomic denominator; functional project percentage remains `NOT_VERIFIED`.
- No current-HEAD remote CI exists because no push was performed. The active GOAL prohibits push.
- MSVC was unavailable locally; this block does not prove the current worktree's MSVC build in CI.
- The installer was not installed or exercised end-to-end. Authenticode signing, in-app visual validation, provider authentication and live mission acceptance remain open.
- No DeepSeek or Qwen review was obtained in this block.
