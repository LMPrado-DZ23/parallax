# CLI mission reviewer host integration — 2026-12-22

## Checkpoint

- Repository: Parallax unification working tree.
- Branch: `codex/v41-parallax-integration`.
- HEAD at verification: `bc4ccfa4c3ba49d730d0a947ae359dc4604406a7` (no commit made in this block).
- Worktree: already contained extensive staged, unstaged, and untracked work before this slice; it was preserved.
- Canonical V4.1 matrix: 132 rows were previously inventoried, all `NOT_VERIFIED`; this slice has not reconciled the normative requirement denominator. Project-wide percentage and completion ETA remain `NOT_VERIFIED`.

## Delivered in this slice

- Added a durable `cli_mission_review_start` MCP tool that creates a one-node mission with an explicit `executor: cli`, role `reviewer`, and selected `cli_id`.
- The tool is hidden unless trusted desktop composition injects a CLI executor. Runtime authorization requires `mission:control`, `memory:write`, and the separate `cli:execute` scope. It does not use `delegate:execute`, invoke inference, or fall back to inference.
- Connected the adapter to the existing `CliAgents` text-only turn path. It supplies the bounded task text, waits for process cleanup on cancellation, and records provider `cli` with the selected CLI ID. It does not provide the project path, project files, or write tools. The child still runs under the normal OS user permissions; this is not an OS sandbox.
- Added a per-call Electron confirmation before dispatch. It identifies the selected project, mission, CLI name/version from scan, prompt character count and SHA-256; states that the CLI may consume its own quota or cause account charges; checks the exact CLI is currently `usable`; and rechecks the selected project after the dialog.
- Added the CLI review tool to the authenticated local MCP-to-desktop runtime bridge with a narrow argument allowlist and local validation for required fields, identifier formats, and text limits; the Electron side rejects a request for a project other than the currently selected project and binds the trusted selected ID before dispatch.
- The confirmation does not disclose or transfer API/OAuth credentials. CLI authentication remains the local CLI's own session.

## Verification

- `npm run typecheck` — PASS, exit 0.
- `npm run build` — PASS, exit 0. Vite transformed 2641 modules; Electron main, server CLI, and preload bundles completed.
- `node --test test/mission-acp-dispatch.test.js test/mission-manager-acp-executor.test.js` — PASS, 26 tests, 0 failed, exit 0. This run preceded the final host-only test assertion correction; the runtime source did not change after it.
- `node --test --test-name-pattern="CLI review start|explicit CLI reviewer" test/mission-acp-dispatch.test.js test/mission-manager-acp-executor.test.js` — PASS, 5 tests, 0 failed, exit 0.
- `npx vitest run src/main/cli-mission-executor.test.ts src/main/agent-runtime-host.test.ts` — PARTIAL: executor tests passed; first host test run failed only because its expected error text was wrong (`Forbidden` is the actual result). The assertion was corrected. A combined rerun produced no test output for over a minute and was interrupted; the changed host test was then run directly and passed.
- `npx vitest run src/main/agent-runtime-host.test.ts -t "exposes durable CLI review"` — PASS, 1 selected test, 7 skipped by pattern, exit 0 after the correction.
- `npx vitest run src/mcp/runtime-bridge.test.ts -t "forwards a bounded CLI review"` — PASS, 1 selected test, 15 skipped by pattern, exit 0. Confirms authenticated loopback forwarding and rejects an unexpected environment argument.
- A second independent static review confirmed the bridge field validation and extra-key rejection. It did not independently verify runtime project authorization; that remains covered by the Electron selected-project equality check and runtime grant policy, not by the bridge-only test.
- `npx oxlint ...` for the changed runtime/host files — exit 0 with two warnings: unused `parseStructured` import in the already-modified `mcp.js`, and an unused `messages` test callback parameter in `helpers-410.js`.
- `git diff --check` — PASS, exit 0. Git emitted existing CRLF-to-LF normalization warnings for dirty files.
- No paid provider calls, CLI model turns, API calls, network calls, push, publication, deployment, or commit were performed.

## Independent review

A separate read-only agent reviewed the changed CLI mission and Electron consent path. It confirmed that the original findings about per-call consent, quota disclosure, and checking the selected CLI as usable were addressed. It found no concrete residual issue in the inspected path. Its review was static; it did not run tests or the CLI, so this is not independent runtime homologation.

## Remaining limits

- No real local CLI turn was run. `usable` is the value returned by the existing local scan and is not independently re-proven in this test.
- CLI processes retain the normal operating-system user's permissions. The adapter withholding project paths/files is not a system sandbox.
- CLI quota or monetary use is not measurable by Parallax for all CLIs; the owner must confirm each dispatch and the runtime does not assert a finite monetary upper bound.
- No installer/package smoke test, full repository test suite, CI run, or end-to-end UI automation was performed in this slice.
- This implements a local CLI reviewer path only; a CLI as a workspace-writing executor is not established by this work.
