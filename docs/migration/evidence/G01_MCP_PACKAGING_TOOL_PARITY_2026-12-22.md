# G01 — Parity between MCP registration and MCPB manifest

Date: 2026-12-22
Repository: Parallax working tree `work/parallax-unification`
Branch: `codex/v41-parallax-integration`
HEAD: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` (local changes remain uncommitted).

## Finding and correction

The first full `npm test` run ended with 71 test files passing and
`src/mcp/packaging.test.ts` failing one test. The packaged server exposed 56 MCP
tool names while `mcpb/manifest.json` listed 50. The six omitted names were
`project_init`, `patch_validate_approve`, `patch_validate`,
`patch_validate_status`, `patch_validate_cancel`, and `verify_model`.

Updated the MCPB manifest descriptions for these six already registered tools.
No tool was hidden or removed. `verify_model` remains explicitly described as
billable, requires native owner consent in the application, and documents that
the local DZ23 budget is not a provider invoice cap. Patch validation continues
to require its existing owner approval gate.

## Verification

EVIDENCE: Initial `npm test` | FAIL, exit code 1 | 72 files; 71 passed, 1 failed; 630 tests passed and 1 skipped. The only reported failure was the MCPB packaging test's exact tool-name mismatch.

EVIDENCE: `npx vitest run src/mcp/packaging.test.ts` after manifest correction | PASS, 1 file / 7 tests, exit code 0. This test checks the MCPB manifest tool names against the actual registered server tool set and starts the bundled server over stdio.

EVIDENCE: Second `npm test` after the correction | PASS, 72 test files; 631 passed, 1 skipped, exit code 0, duration 157.90s.

EVIDENCE: `npm run pack:mcpb` | PASS, exit code 0 | Plugin bundle rebuilt; MCPB manifest validation passed and local package was generated at `release/Parallax-0.4.6.mcpb` (302,850 bytes; SHA-256 `0768D2E569639C4E2319B93CE2E358D10EDD129D11E4334D3C9D0F552B8237FA`). This is a local artifact, not installed or published.

EVIDENCE: `npx oxlint src/mcp/packaging.test.ts` | PASS, exit code 0.

EVIDENCE: `git diff --check` | PASS, exit code 0. Existing line-ending normalization warnings were emitted; no normalization was applied.

## Remaining limits

- NOT_VERIFIED: installation and invocation from a real Claude/Codex MCP client, with and without the Parallax desktop runtime running.
- No provider call, publish, commit or push occurred.
- The V4.1 matrix remains 132/132 `NOT_VERIFIED`; these tests do not independently promote a matrix requirement.
