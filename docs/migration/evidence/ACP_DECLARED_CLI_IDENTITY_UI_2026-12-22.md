# Declared CLI identity in ACP mission selection

Date: 2026-12-22
Repository: `LMPrado-DZ23/parallax`
Branch at implementation: `codex/v41-parallax-integration`
Status: local implementation; awaiting push CI for its commit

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
