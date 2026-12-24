# U01 — Standalone runtime with optional CLIs absent

Date: 2026-12-22  
Worktree: `work/parallax-unification`  
Branch: `codex/v41-parallax-integration`  
SHA: `8d431417d46bc350cce8addaf9552b6593a90d49`

## Criterion

V4.1 U01: start the engine without Electron and without optional CLIs. Required evidence: module graph and clean initialization.

## Evidence

- `integrations/agents-runtime/package.json` is a Node package with `src/index.js` as its executable entry and no Electron dependency in its direct or optional dependencies.
- The test scans every JavaScript file under `integrations/agents-runtime/src` for literal Electron module references in common static, dynamic-import, and CommonJS forms and requires none to match. This is a bounded text scan; computed module names and a complete transitive dependency graph are not covered.
- The test `integrations/agents-runtime/test/installation.test.js` starts the copied runtime using the absolute `process.execPath` and the `--stdio` transport. The new case supplies an isolated empty `PATH`, redirects `HOME`/`USERPROFILE`/`APPDATA`/`LOCALAPPDATA` to its temporary fixture, explicitly selects optional account providers, then completes MCP initialization, `provider_inventory`, and `project_init`. It asserts all CLI inventory entries are disabled and that the local project state was created. No provider request is sent.
- `node --test integrations/agents-runtime/test/installation.test.js` — PASS, 4 tests, 0 failures, 0 skipped; exit code 0.
- `git diff --check` — PASS, exit code 0; Git emitted CRLF/LF advisories for other existing modified files.
- An independent reviewer checked the final test version. The reviewer classified the covered scenario as locally verified but identified that the text scan does not prove absence of computed imports or a complete transitive Electron dependency graph. The test does not assert clean package installation.

## Scope and status

This verifies local MCP startup and three local operations under Node, with no direct/optional Electron dependency or detected literal import and with CLI adapters disabled in an isolated environment. It does not prove that every computed/transitive import graph is Electron-free, establish clean-machine package installation, validate runtime artifact provenance, or complete G00. The canonical V4.1 matrix remains unchanged and still records U01 as `NOT_VERIFIED` until its G00 source/denominator reconciliation and evidence ledger are accepted. No paid providers or external services were called.
