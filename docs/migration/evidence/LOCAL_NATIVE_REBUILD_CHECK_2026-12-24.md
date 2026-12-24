# Native rebuild check

The existing prebuild failed install-smoke because WorkspaceRoot lacked installNativeAddon. It was preserved unchanged.

Locally compiled the current Rust source for x86_64-pc-windows-gnu using cargo build --locked. The installed MinGW toolchain lacked libnode; a temporary import archive was generated from the installed Node executable with gendef/dlltool. The napi build script additionally checks for a libnode.dll filename, so a temporary sentinel was used for that existence check. This environment-specific workaround is not a validated distribution toolchain.

The resulting debug DLL passed install-smoke.mjs, runtime-smoke.mjs and process-smoke.mjs. A copy with the .node extension in the ignored Cargo target directory passed native-workspace-lifecycle.test.js with native backend explicitly enabled, 3/3. No prebuild was replaced. Release packaging and a reproducible clean toolchain build remain unverified.

The generated debug DLL was also packaged locally with the repository packager, and npm run check:agents-runtime-native passed all three smoke scripts. Its PE imports node.exe. The Electron check did not produce a valid ABI result, so the original tracked prebuild was restored from its backup and confirmed identical to HEAD. Do not distribute the generated debug binary. Electron-compatible import/delay-load behavior remains open.

The application-wide `npm test -- --maxWorkers=2 --reporter=dot` completed with 82 files and 716 tests passed, 2 skipped, exit 0. Renderer test stderr contained unavailable key-store warnings in the test environment.
