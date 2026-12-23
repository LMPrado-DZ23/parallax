# Claude Code mission adapter — 2026-12-23

## Scope and checkout

- Repository: `LMPrado-DZ23/parallax`
- Branch: `codex/v41-parallax-integration`
- Base commit: `ed8a93ce7d01051caaa2fd33004a99e953ae2c59`
- Added the `claude-code` identity to the existing trusted CLI mission path; no standalone second CLI runner was introduced.
- No model turn, provider/API request, login operation, or paid call was made.

## Implementation

- `src/main/cli-agents.ts` now registers Claude Code from the shared CLI discovery identity `claude-code` and reuses the already implemented `buildTurnArgs` and `parseClaudeLine` from `src/main/claude-code.ts`.
- Mission role selection continues through the existing trusted `CliAgents` executor. It runs in Parallax's per-turn temporary directory and uses the common cancellation, output limits, process cleanup, consent, and no-inference-fallback path.
- The adapter uses Claude's default model when the mission requests `model: "default"`; it does not pass the literal word `default` as a model identifier.
- Version inspection fails closed unless the executable's help still advertises safe mode, an empty tools list, strict MCP configuration, disabled session persistence, streaming JSON output, and a system prompt option.
- The actual installed Claude Code reports version `2.1.347`. Its local `--help` output advertises each required option, including safe mode disabling CLAUDE.md, skills, plugins, hooks, MCP servers, custom commands, and agents. Only `--version` and `--help` were run.

## Verification

- `claude --version` | `2.1.347 (Claude Code)` | exit 0.
- `claude --help` | exit 0; focused output inspection confirmed all required adapter flags.
- `npx vitest run src/main/cli-agents.test.ts --maxWorkers=1` | **1 file passed, 91 passed, 1 skipped, 0 failed** | exit 0 | duration 159.17 seconds. The installed-Claude case performed only version/help checks, no model turn.
- `npx vitest run src/main/cli-agents.test.ts -t "lista usável|Claude Code: safe mode|Claude Code: parser|Claude Code instalado" --maxWorkers=1` | **4 passed** | exit 0.
- `npx vitest run src/main/cli-review-consent.test.ts src/main/cli-mission-executor.test.ts src/main/agent-runtime-host.test.ts src/mcp/runtime-bridge.test.ts --maxWorkers=1` | **4 files passed, 43 passed, 0 failed** | exit 0 | duration 37.22 seconds.
- `npm run typecheck` | PASS | exit 0.
- `npm run lint` | PASS | exit 0.
- `npm run build` | PASS | exit 0. Vite transformed 2,641 modules; Electron main, server CLI and preload bundles completed.

The successful build emitted one existing-looking warning from `integrations/agents-runtime/src/native-workspace.js:17`: `import.meta` is unavailable in the `cjs` output format. This block did not modify that file or its output format; the warning is recorded for separate investigation.

## Limits and V4.1 status

- This proves local adapter registration, safe-flag compatibility for the installed Claude Code version, parser compatibility with recorded stream events, and the complete local CLI agent test file.
- It does not prove Claude authentication or a real mission turn, does not prove Claude Code can inspect arbitrary project files, and does not claim write access. Mission execution remains text/evidence based and a worker response is only a proposed diff for the separate sandbox/approval path.
- V4.1 CLI-01/02 real cross-CLI workflow, cancellation/recovery under a real mission, and CLI comparison criteria remain `NOT_VERIFIED`. No row in the canonical matrix was marked verified by this block.

`EVIDENCE: local version/help, Vitest, typecheck, lint and build commands | results above | base SHA ed8a93ce7d01051caaa2fd33004a99e953ae2c59 | no provider call.`
