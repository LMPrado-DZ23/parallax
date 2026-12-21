# G01 / PX-05 — Packaged runtime and AI Bridge sidecar

Date: 2026-12-22
Branch: `codex/v41-parallax-integration`
HEAD at start: `65f6e16`
Scope: local Windows builds and process-level smoke/integration tests. No real provider request, OAuth login, push, publication, or deployment.

## DZ23 runtime bundle

- `npm run check:agents-runtime-bundle` — PASS, exit 0.
- The build replaced `dist/dz23-runtime` with a fresh bundle from `integrations/agents-runtime`; esbuild produced `src/index.js` (2.0 MB) and `src/profile-verifier-cli.js` (118.8 KB), and generated notices for 25 third-party packages.
- Its MCP stdio smoke connected with the local MCP SDK client, listed 39 tools, found `health_check` and `mission_start`, and deliberately dispatched no mission. The invalid profile-verifier fixture failed closed with a bounded receipt.
- This is an actual Node bundle smoke, not a live provider or CLI executor test.

## AI Bridge service and Windows executable

- `python build_parallax_service.py` from `integrations/provider-bridge` — PASS, exit 0. PyInstaller 6.22.3 generated `integrations/provider-bridge/dist/ParallaxProviderBridge.exe` using Python 3.12 on Windows 11. PyInstaller logged two missing optional `pycparser` hidden-import warnings; build completed successfully.
- `npx vitest run src/main/provider-bridge-host.integration.test.ts` — PASS, 1 file, 2/2 tests, exit 0.
- One test started the local Python service with isolated temporary user data and checked state, catalog, destination metadata, settings and OAuth provider metadata without login.
- The other started the generated Windows executable with isolated temporary storage and exercised its JSONL control channel, provider configuration changes, settings, OAuth metadata, and a proxy request against a loopback mock provider. The test removed its isolated data afterward. No external provider or OAuth endpoint was used.
- These prove the two local sidecar process paths and their mocked gateway contract. They do not prove packaged Electron installer behavior, external client interoperability, OAuth completion, or inference against a real provider.

## Project status

These local bundle checks add packaging evidence but do not close G01 or PX-05, whose V4.1 acceptance includes broader clients, native addon/installer, and end-to-end operations. The canonical matrix remains at 132 `NOT_VERIFIED` rows; verified progress is still 0/132 (0%).
