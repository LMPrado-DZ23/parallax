# Parallax local build and runtime smoke — 2026-12-21

## Checkout

- Branch: `codex/v41-parallax-integration`
- HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`
- Dirty worktree preserved; no commit, push, publication, deploy, or provider call.
- Existing `dist/` contained 158 files totaling 503,054,903 bytes, including local/release artifacts. It was not overwritten.

## Application checks

- `npm test` → PASS: 69 files, 600 tests passed, 1 skipped, 0 errors; 183.09 s.
- `npm run lint` → PASS, exit 0.
- `npm run typecheck` → PASS, exit 0 for `tsconfig.json`, `tsconfig.node.json`, and `tsconfig.mcp.json`.
- Vite production renderer build → PASS, 2,641 modules transformed, built in 3.11 s.
- Electron main/preload/server esbuild production bundles → PASS, built in 1.80 s.
- Because standard build scripts write into the existing `dist/`, the renderer and Electron outputs were directed to a new `%TEMP%` build directory. These results use the current source tree and the currently available shared `node_modules` junction; a clean lockfile install was not performed.

## Agents runtime bundle smoke

- To avoid `scripts/build-agents-runtime.mjs` replacing the existing ignored `dist/dz23-runtime`, an isolated temporary copy of the current runtime source and build/smoke scripts was used.
- The first temporary attempt excluded the runtime's own dependencies and reported zero third-party notices; that attempt was not accepted as final evidence.
- The source runtime's existing `node_modules` directory was then linked into the temporary copy and the build/smoke was repeated.
- Corrected isolated bundle build → PASS, 25 third-party package notices, 1,495 lines in `THIRD_PARTY_LICENSES.txt`.
- `node scripts/smoke-agents-runtime-bundle.mjs` against that fresh bundle → PASS: verifier failed closed as expected; MCP listed 39 tools including `mission_start`; no mission or provider was dispatched.
- Bundle hashes at the corrected temporary build: `src/index.js` `B25A9DD95F3D91BADECD428056CD9039BD8C0000989C52332723BD62A9BCF01D`; `src/profile-verifier-cli.js` `61B868DA4126083D2182603A83A41C462A4AD852ECE6AA7DD619FE5A614ED768`; `THIRD_PARTY_LICENSES.txt` `498C9293916E5A8265FB3BFCC683DF263702B88530363409E2845F8560BF3084`.

## Limits and project progress

- These local build/test gates do not prove live CLI execution, provider authentication/inference, Windows native Job Object execution, full three-project feature parity, or release readiness.
- V4.1 matrix diagnostic remains 0/132 verified (0% raw). The official percentage and ETA remain `NOT_VERIFIED` because G00 has not approved an atomic denominator and measured the remaining work.
