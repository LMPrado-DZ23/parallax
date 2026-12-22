# Windows native publisher CI evidence

Date: 2026-12-22
Repository: `LMPrado-DZ23/parallax`
Branch: `codex/v41-parallax-integration`
Commit: `32c80028cc319a9ca7b9d42316d03056f564e2af`
Workflow run: [51199744536](https://github.com/LMPrado-DZ23/parallax/actions/runs/51199744536)

## Result

The complete workflow run passed all four jobs: Desktop application, Provider
bridge, Agents runtime, and Agents runtime (Windows Job Object).

On the Windows Job Object job, these steps completed successfully:

- `npm run check --prefix integrations/agents-runtime`
- `npm run build:agents-runtime-native`
- `npm run check:agents-runtime-native`
- `npm run test:gate --prefix integrations/agents-runtime`

The build log reported `NATIVE_ADDON_PACKAGE=PASS` for `win32-x64`, producing
1,498,112 bytes at `native/prebuilds/win32-x64/dz23_workspace_napi.node`.
The handle-based publication smoke reported `NATIVE_ADDON_INSTALL_SMOKE=PASS`.
The Windows runtime gate reported 1,124 tests, 1,109 passed, 0 failed; the
remaining 15 were skipped by the suite. Its reported aggregate coverage was
94.23% statements, 86.10% branches, and 91.00% functions.

The Desktop application job also passed its typecheck, lint, tests, runtime-bundle
consistency check, and web build. The Provider bridge job passed its test step.
The Agents runtime job passed its check and `test:gate` steps.

## Scope and limits

This is CI execution evidence for the exact commit above. It verifies the Windows
native publisher build and smoke in GitHub Actions. It does not prove the full
V4.1 function-parity matrix, operation in the user's installed desktop build,
external provider/OAuth behavior, or release readiness. No provider inference was
called by these tests. No requirement status in the V4.1 matrix is changed by
this record.
