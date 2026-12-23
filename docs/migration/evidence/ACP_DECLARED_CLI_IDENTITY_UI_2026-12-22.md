# Declared CLI identity in ACP mission selection

Date: 2026-12-22
Repository: `LMPrado-DZ23/parallax`
Branch at implementation: `codex/v41-parallax-integration`
Implementation commit: `b8cbf69274d1fdab2f1c79ea9b05e9da052726d0`
CI run: [51204178408](https://github.com/LMPrado-DZ23/parallax/actions/runs/51204178408)
CI run 51204178408: all four jobs passed (Desktop application, Provider bridge,
Agents runtime and Windows Job Object).
Follow-up regression commit: `56b8631944717d8bd146d2f8f5f5cbc5564ae1f8`.
CI run [51205757929](https://github.com/LMPrado-DZ23/parallax/actions/runs/51205757929)
also passed all four jobs, including the Windows Job Object runtime gate.
Documentation follow-up: `309ed7f5fb778d8047e53c4787553361dd0de538`.
CI run [51207201682](https://github.com/LMPrado-DZ23/parallax/actions/runs/51207201682)
passed all four jobs.

## Change

ACP profiles with a declared CLI adapter now carry only `cliAdapter.catalogId`
and `cliAdapter.version` in the renderer DTO. The mission profile list, manual
executor/reviewer selectors and adaptive candidate list display that declaration.
Generic ACP profiles keep their existing labels. The profile's binary path and
SHA-256 are not added to this DTO field. The label is explicitly a declaration;
it does not authenticate the vendor or prove the CLI-reported version.

No task dispatch, permission, routing, authentication or process-launch behavior
changed. This does not add executor capability to a CLI without a verified ACP
adapter and does not prove any provider/CLI execution.

## Verification

- `npx vitest run src/main/dz23-acp-profile-catalog.test.ts --maxWorkers=1` — PASS,
  10 tests, exit 0. The CLI DTO assertions confirm the declared ID/version are
  present while `binaryPath` and `binarySha256` are absent.
- `npx vitest run src/main/dz23-mcp-runtime-bridge.test.ts --maxWorkers=1` — PASS,
  16 tests, exit 0. A CLI adapter declaration is removed by the public MCP
  projection, which continues to return only opaque profile ID and version.
- Follow-up `src/main/dz23-mcp-runtime-bridge.test.ts` fixture and assertion verify
  the same opaque MCP projection when an ACP profile includes a declared CLI ID
  and version; the focused file passed 16 tests, exit 0. CI run 51205757929 passed
  Desktop application, Provider bridge, Agents runtime, and Windows Job Object.
- `npx vitest run src/main/cli-mission-executor.test.ts src/main/cli-agents.test.ts --maxWorkers=1`
  — PASS, 2 files, 90 tests passed and 1 skipped, exit 0 (65.52 s). These are local
  tests of contracts and fixtures; they do not prove a real vendor CLI reviewed a
  repository or completed a mission.
- `npm run typecheck` — PASS, exit 0.
- `npm run lint` — PASS, exit 0.
- `npm run build` — PASS, exit 0 (renderer, Electron main, server and preload).
- The two affected test cases also passed individually: the CLI-profile security
  test in `src/main/cli-agents.test.ts` and the isolated MCP mission-status test in
  `src/main/dz23-mcp.test.ts`.
- Full local `npm test` — FAIL, 658 passed, 1 skipped, 2 timed out. Both timed-out
  tests passed on isolated rerun; the cause of the combined-run timeouts is not
  proven, so the local full-suite result remains failed.

## Review and rollback

Integrator review only; no independent reviewer was available because the local
agent thread limit was reached. Revert the single commit containing this slice to
roll it back; the older profile DTO and UI labels remain compatible with generic
ACP profiles.

No provider/model call, external CLI execution, secret access, publication,
deployment or merge was performed.
