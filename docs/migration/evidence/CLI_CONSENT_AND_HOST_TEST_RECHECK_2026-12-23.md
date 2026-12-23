# CLI consent and host test recheck — 2026-12-23

## Scope and checkout

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- HEAD under test: `41791d0c775e4917de944971929b23fb42b261f8`
- Worktree had one pre-existing modified evidence file and thousands of untracked test/evidence artifacts. They were preserved; this recheck did not stage or modify them.
- Scope: selected workspace evidence consent, CLI mission adapter, trusted runtime host, and authenticated MCP bridge tests.
- No provider/API calls or CLI model turns were made.

## Verification

Command:

```text
npx vitest run src/main/cli-review-consent.test.ts src/main/cli-mission-executor.test.ts src/main/agent-runtime-host.test.ts src/mcp/runtime-bridge.test.ts
```

Result: **4 test files passed, 43 tests passed, 0 failed**, exit code 0; Vitest 5.0.3, duration 21.09 seconds.

These are local tests with controlled/fake CLI and runtime dependencies. They verify the local consent/evidence/host/bridge contracts represented by the test files, not a real vendor CLI turn, account authentication, real vendor file access, or cross-CLI execution.

## Observed implementation properties

- `src/main/cli-review-consent.ts` limits selected evidence to five relative workspace files, 8,000 characters per file and 16,000 total; it hashes the selected content, discloses file identity in the native confirmation, then rereads and compares the evidence before dispatch.
- The CLI process receives the prompt and explicitly selected file contents, not a workspace path or project write tools. It runs with the normal OS user's process permissions, so this mechanism is not an OS sandbox.
- `src/main/cli-mission-executor.ts` requires reviewer/worker roles, bounds text, propagates cancellation, waits for cleanup, and requires worker output to be a unified diff. The separate runtime sandbox and approval path remains responsible for validating/applying a proposal.
- `src/main/agent-runtime-host.ts` injects the CLI executor only through trusted main-process composition. The MCP mission path fails closed when the injection is absent and does not fall back to inference.

## V4.1 status and remaining gap

- This recheck strengthens local evidence for the implementation contracts behind CLI-03/04 and the consent portion of CLI-01.
- It does **not** satisfy the V4.1 real-run acceptance for Claude Code → DZ23 MCP → Codex CLI, the reverse direction, actual process recovery/cancellation with vendor CLIs, or CLI comparisons. These remain `NOT_VERIFIED` until those exact runs are safely executed and recorded.
- The focused tests do not establish that all discovered CLIs have usable task adapters. Discovery remains distinct from verified execution.
- No project-wide percentage is inferred from these 43 tests; the canonical matrix still requires requirement-to-atomic-evidence reconciliation.

## Evidence record

`EVIDENCE: npx vitest run ... | 4 files / 43 passed / 0 failed | exit 0 | Vitest 5.0.3 | HEAD 41791d0c775e4917de944971929b23fb42b261f8.`
