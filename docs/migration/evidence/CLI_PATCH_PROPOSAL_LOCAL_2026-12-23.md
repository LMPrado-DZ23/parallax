# CLI patch proposal local verification — 2026-12-23

## Scope

Implemented a text-only CLI worker path for proposing unified diffs. The existing independent CLI reviewer path remains available. The CLI receives only the consented task text and explicitly selected evidence; this adapter gives it no project path or tools. The CLI process still runs with the operating-system user's normal permissions.

The runtime persists a bounded worker output under the `cli-patch` DAG node. `cli_mission_patch_read` is project-scoped, accepts only that task ID, requires a diff-shaped result, caps the response at 64,000 characters, and returns SHA-256. It does not apply the proposal. Application remains a separate sandbox validation and owner-approval flow.

## Evidence

- `node --test test/mission-acp-dispatch.test.js` in `integrations/agents-runtime`: PASS, 18 tests, 0 failures.
- `npm test -- --run src/main/cli-review-consent.test.ts src/main/cli-mission-executor.test.ts src/mcp/runtime-bridge.test.ts`: PASS, 3 files, 28 tests, 0 failures.
- `npm run typecheck`: PASS (renderer, Node, and MCP TypeScript projects).
- `git diff --check`: PASS.

## Limits

- No real CLI/model call was made. End-to-end generation by an installed provider CLI remains NOT_VERIFIED under the no-spend constraint.
- This block does not validate or apply the resulting patch. The sandbox apply/approval integration must be verified separately.
- Windows OS-level confinement of the CLI process is not established by this adapter.
