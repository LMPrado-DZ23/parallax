# `project_init` MCP compatibility slice

## Scope

Adds the DZ23 `project_init` memory operation to the Parallax MCP facade. The
operation is restricted to a project already registered and selected in the
trusted Parallax desktop process. The caller may pass the source operation's
optional `workspace`, `repository`, and `branch` metadata; any supplied workspace
must resolve to the selected registered directory. The public receipt contains
only the project ID and `initialized` status.

This slice does not establish complete semantic parity for all MCP operations,
does not change V4.1 matrix status, and does not prove actual Electron UI runtime
behavior or the complete three-repository migration.

## Implementation

- MCP tool `project_init` uses the source field names and bounds (`project_id`,
  optional `workspace`/`repository` up to 1024 characters and `branch` up to 255).
- Authenticated loopback bridge accepts only those fields and projects a minimal
  response. Unknown keys are rejected.
- Main process resolves the project from the Parallax registry, requires it to
  match the currently selected project, resolves both registered and selected
  paths with `realpath`, and checks any caller workspace against that real path.
- A local write is idempotent metadata initialization. Cancellation before
  dispatch prevents it; cancellation after the write starts cannot roll back the
  completed metadata update.
- No provider call is involved.

## Evidence

- Source schema: `integrations/agents-runtime/src/tools.js`, `project_init` tool
  definition; handler: `integrations/agents-runtime/src/mcp.js` and
  `integrations/agents-runtime/src/memory.js`.
- Parallax authorization helper: `src/main/dz23-project-initialization.ts`.
- Tests: `src/main/dz23-project-initialization.test.ts`,
  `src/main/dz23-mcp-runtime-bridge.test.ts`,
  `src/mcp/runtime-bridge.integration.test.ts`, and `src/mcp/server.test.ts`.
- `npm exec vitest -- run src/main/dz23-project-initialization.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts` — PASS, 4 files / 35 tests.
- `npm run typecheck` — PASS.
- `npm run lint` — PASS.
- `git diff --check` on the changed slice — PASS; Git may emit existing CRLF normalization warnings for `src/main/index.ts`.

## Independent review

Read-only review by Raman the 4th identified that prior transport tests used a
fake callback and did not exercise production scope logic, and noted the
cancellation semantics. The authorization logic was extracted into the helper
used by production and tested with a matching junction, a different directory,
and a different project ID. The MCP description now documents cancellation after
the write begins. The reviewer did not execute tests; the integrator ran the
commands above after addressing those findings.

## Remaining limitations

- `G01` remains `NOT_VERIFIED`; no matrix row is closed by this slice.
- Full compatibility across MCP operations and the three source repositories is
  still incomplete.
- The current V4.1 matrix has 132 rows and all 132 remain `NOT_VERIFIED`.
- No commit, push, CI run, paid call, or publication was performed.

## Revalidation after metadata round-trip coverage — 2026-12-22

- The public Parallax MCP integration test now sends all optional source metadata
  (`workspace`, `repository`, and `branch`) through `project_init` and asserts that
  each field reaches the authenticated runtime bridge unchanged.
- `npm exec vitest -- run src/main/dz23-project-initialization.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts` — **PASS**, 4 files / 37 tests, exit 0.
- After adding the round-trip assertion, `npm exec vitest -- run src/mcp/runtime-bridge.integration.test.ts` — **PASS**, 1 file / 1 test, exit 0.
- After the test edit, `npm run typecheck` — **PASS**, exit 0; `npm run lint` — **PASS**, exit 0.
- The added integration test and this evidence file are currently untracked in the
  preserved working tree. The Parallax checkout remains at HEAD
  `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7`; verification covers the dirty local
  tree, not a commit or packaged Electron run.
- This strengthens evidence for optional metadata transport only. It does not
  prove all `project_init` authorization paths end-to-end, complete source/runtime
  semantic parity, or a V4.1 atomic requirement. G01 remains `NOT_VERIFIED`; do
  not promote a matrix row on this evidence alone.

## Runtime persistence check — 2026-12-22

- Added a separate session test that launches the actual local bundled DZ23
  runtime in a temporary state directory, calls its MCP `project_init` tool,
  then reads the persisted `projects/<id>/project.json` record and verifies the
  exact repository and branch values.
- Reproduced locally: `npm exec -- vitest run src/main/dz23-mission-runtime-session.test.ts --reporter=verbose`
  — **PASS**, 1 file / 28 tests, exit 0. This uses the local runtime and temporary
  files only; it does not call a provider.
- With both test additions present: `npm run typecheck` — **PASS**, exit 0;
  `npm run lint` — **PASS**, exit 0. Both added test files have zero trailing
  whitespace lines.
- This proves persistence through the local runtime tool path for repository and
  branch metadata. It still does not prove the full Electron project-selection
  authorization path in one end-to-end test, remote distribution, or all MCP
  compatibility requirements. Matrix status remains unchanged.

## Local MCP authorization-to-persistence integration — 2026-12-22

- The bridge integration now runs `project_init` through an in-memory MCP client,
  the production loopback bridge, the real `initializeAuthorizedProject` helper,
  and a real `Dz23MissionRuntimeSession` using the local runtime over stdio. It
  reads `project.json` and verifies the canonical workspace, repository, and
  branch written by that flow.
- A second call names a different existing workspace. The MCP call returns an
  error, the authorized initializer callback is not entered again, and the
  persisted record remains unchanged.
- Independent review confirmed the local path and no-write assertion. It found a
  partial-setup cleanup gap; cleanup is now registered immediately per resource,
  runs all teardown steps, and fails the test if any teardown rejects. The final
  five-file regression run was repeated after that fix.
- `npm exec -- vitest run src/main/dz23-project-initialization.test.ts src/main/dz23-mcp-runtime-bridge.test.ts src/main/dz23-mission-runtime-session.test.ts src/mcp/runtime-bridge.integration.test.ts src/mcp/server.test.ts` — **PASS**, 5 files / 65 tests, exit 0.
- After the cleanup fix: `npm run typecheck` — **PASS**, exit 0; `npm run lint` —
  **PASS**, exit 0; both changed test files have zero trailing-whitespace lines.
- Scope limit: this harness does not start Electron or exercise the actual
  `src/main/index.ts` production composition. Treat the integration as local
  authorization-helper/runtime-path evidence, not installed-app proof. No V4.1
  matrix row is promoted; all 132 statuses remain `NOT_VERIFIED`.
