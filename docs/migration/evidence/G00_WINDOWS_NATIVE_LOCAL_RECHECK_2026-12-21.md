# Windows native Job Object local recheck — 2026-12-21

## Scope and safety

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- SHA observed: `8d431417d46bc350cce8addaf9552b6593a90d49`
- The checkout had pre-existing local changes; no source or tracked project files were changed for this proof.
- The native build and import library were emitted only below a unique `%TEMP%` directory.
- No packages were installed, no network access was needed, and no model/provider calls were made.
- This temporary artifact is **not** the project’s packaged MSVC/Electron artifact.

## Build detail

The local environment has MinGW-w64 GCC 16.2.0 and Node v26.13.1, but no MSVC SDK. `node.exe` exports the Node-API symbols needed by the N-API addon. I generated a temporary GNU import library from the exports in that executable, set `LIBNODE_PATH` and `CARGO_TARGET_DIR` to the temporary directory, and built the existing Rust source offline:

```text
cargo build --offline --locked --manifest-path integrations/agents-runtime/native/workspace-napi/Cargo.toml --target x86_64-pc-windows-gnu
```

Result: **PASS**, exit code 0, 57.02 seconds. The generated import library included 161 Node-API exports. Node v26.13.1 executable SHA-256: `F5109DC868EC38703AD8F305E0ACEECE717CB60D4889873F434017AF4E96CCCB`. The temporary addon SHA-256: `5B4D23A8D5860ED1F9CDD9D954C6B3068E8401BD7010AB9406229CA9D3230C08`. The addon loaded under the exact Node executable used to derive its import library and reported process ABI version 2. This proves local testability under that Node runtime; it does not prove compatibility with Electron’s packaged host executable or the configured MSVC distribution target.

## Native smoke evidence

Commands:

```text
node native/workspace-napi/process-smoke.mjs <temporary-addon.node>
node native/workspace-napi/runtime-smoke.mjs <temporary-addon.node>
```

Results:

- `process-smoke.mjs`: **PASS**. The root process exited while its descendant remained active; native Job Object termination then reported `activeProcesses=0`, and the descendant exited.
- `runtime-smoke.mjs`: **PASS**. Twenty junction swaps; native and product read/list/search paths made 22 calls each; no outside content was returned. Traversal, symlink, hardlink, size-limit, and root-symlink checks passed.

## Runtime tests with the temporary addon

The environment used both `DZ23_WINDOWS_JOB_ADDON_PATH` and `DZ23_WORKSPACE_NATIVE_ADDON` to point to the temporary addon.

Focused command:

```text
node --test test/acp-process.test.js test/cli-process.test.js test/account-providers-430.test.js test/sandbox-process.test.js test/sandbox-approval-u09.test.js test/workspace.test.js
```

Result: **51 tests, 45 passed, 6 skipped, 0 failed**, exit code 0. Windows ACP stdio, CLI output caps/cancellation, and Windows account CLI timeout tests that had been skipped without the addon executed and passed. Remaining skips are platform-conditional or deliberately prohibit substituting a test spawner for the native Windows launcher.

Full runtime command:

```text
npm test
```

Result: **1065 tests, 1055 passed, 10 skipped, 0 failed**, exit code 0, duration 344.3 seconds. The suite included `patch_validate` running its ACP fixture inside a Docker container and confirming cleanup, plus the Windows native process paths. Ten platform/contract-conditional skips remain; their exact individual names are not claimed from the truncated console output.

## Limits and next proof

- The local addon used a Node executable import library and GNU target; it is not evidence for the MSVC artifact built by the project’s `build:agents-runtime-native` script or for Electron packaging.
- A real third-party vendor CLI was not launched. The ACP-in-Docker fixture is a first-party test agent, not a provider integration.
- The app’s packaged artifact path, MSVC build, Electron ABI loading, and full installed app behavior remain to be proven.
- The V4.1 matrix remains unchanged: all 132 rows are still `NOT_VERIFIED`. This test result improves local runtime evidence but does not by itself complete a matrix requirement or change the formal percentage.
